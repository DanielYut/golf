"""End-to-end tests: a real server, a big screen, viewer screens and phones in headless Chrome.

    python tests/run_tests.py                 # everything (about 4 minutes)
    python tests/run_tests.py rooms leave     # just these

Needs Chrome (or set CHROME=<path>) and the server's requirements. Each test starts its own server on a
free port and cleans up its temporary files. Exit code 0 = all passed.
"""
import asyncio
import json
import re
import sys
import time
import traceback

from harness import Env, take_turn

TESTS = {}


def test(fn):
    TESTS[fn.__name__.removeprefix("test_")] = fn
    return fn


def check(cond, msg):
    if not cond:
        raise AssertionError(msg)


def no_errors(*tabs):
    errs = [e for t in tabs for e in t.errors]
    check(not errs, f"page errors: {errs[:3]}")


async def play_until(env, phones, done, max_turns=14, timeout=60):
    """Let the phones take turns until done() is true (or max_turns shots)."""
    shots = 0
    end = time.monotonic() + timeout * max_turns
    while shots < max_turns and time.monotonic() < end:
        if await done():
            return shots
        for p in phones:
            if await take_turn(p):
                shots += 1
                await asyncio.sleep(2.5)
                break
        else:
            await asyncio.sleep(0.5)
    return shots


@test
async def test_rooms():
    """Online room: a viewer screen mirrors the host shot for shot; swings travel over the direct link."""
    async with Env() as env:
        host, view, phone = await env.tab(), await env.tab(), await env.tab("phone")
        room = await env.open_room(host)
        await view.goto(f"{env.base}/watch?room={room}", 3)
        await env.join(phone, room, "測")
        await phone.click("hostBtn")
        for n in range(3):
            check(await phone.wait("document.getElementById('pTurn').classList.contains('on')", 60), f"no turn {n + 1}")
            await take_turn(phone)
            await asyncio.sleep(9)   # flight + result
            h = [await host.text("roster"), await host.text("hiDist")]
            v = [await view.text("roster"), await view.text("hiDist")]
            check(h == v, f"viewer out of sync after shot {n + 1}: host {h} viewer {v}")
        msg = await host.ev("window.__msg")
        check(msg["dc"].get("pose", 0) > 0, f"no swing poses over the direct link: {msg}")
        no_errors(host, view, phone)


@test
async def test_roomlist():
    """The start screen lists online rooms to watch (public by default): what is on and who plays; a tap opens
    it as a viewer. A room the host made private isn't listed."""
    async with Env() as env:
        host, phone, prac, pphone, pick = await env.tab(), await env.tab("phone"), await env.tab(), await env.tab("phone"), await env.tab()
        room = await env.open_room(host)
        await env.join(phone, room, "阿明")
        proom = await env.open_room(prac, "practice")
        await env.join(pphone, proom, "小練")
        await pick.goto(env.base + "/", 3)
        await pick.mouse_click("mPlay")
        await pick.mouse_click("mJoinOpen")
        # under the room number: who is playing, the practice range too
        check(await pick.ev("getComputedStyle(document.getElementById('roomList')).display !== 'none'"), "no room list under the room number")
        pitem = f"document.querySelector('.roomItem[data-room=\"{proom}\"]')"
        check(await pick.wait(f"{pitem}?.textContent.includes('小練') && {pitem}.textContent.includes('練習場')", 15),
              f"the practice room isn't listed: {await pick.text('roomList')!r}")
        item = f"document.querySelector('.roomItem[data-room=\"{room}\"]')"
        check(await pick.wait(f"{item}?.textContent.includes('阿明')", 15), f"room {room} isn't in the list: {await pick.text('roomList')!r}")
        check(await pick.ev(f"{item}.textContent.includes('大廳')"), "the list doesn't say it's in the lobby")
        # a game under way shows its course and hole
        await phone.click("hostBtn")
        check(await pick.wait(f"{item}?.textContent.includes('第 1/')", 15), f"no hole in the list: {await pick.text('roomList')!r}")
        # a tap opens the room as a viewer
        await pick.ev(f"{item}.click()")
        check(await pick.wait(f"location.pathname === '/watch' && location.search.includes('{room}')", 10), "the tap didn't open the room")
        check(await host.wait("document.getElementById('roster').textContent.length > 0", 5), "host lost its game")
        # private: off the list (the host's switch, in the lobby)
        await host.press("Escape", "Escape", 27)
        await host.wait("document.getElementById('dlg')?.classList.contains('on')", 5)
        await host.mouse_click("dlgOk")
        check(await host.wait("document.getElementById('lobby').classList.contains('on')", 10), "not back in the lobby")
        check(await host.ev("document.getElementById('pubBtn').textContent.includes('公開')"), "the room isn't public by default")
        await host.mouse_click("pubBtn")
        check(await host.wait("document.getElementById('pubBtn').textContent.includes('不公開')", 5), "the switch didn't turn private")
        other = await env.tab()
        await other.goto(env.base + "/", 3)
        await asyncio.sleep(6)
        check(not await other.ev(f"!!{item}"), "a private room is still listed")
        print(f"      room {room} listed, watched, then private")
        no_errors(host, phone, prac, pphone, pick, other)


@test
async def test_restart():
    """After a server restart every phone gets its own player (ball, name, score) back."""
    async with Env() as env:
        host = await env.tab()
        phones = [await env.tab("phone") for _ in range(3)]
        room = await env.open_room(host)
        for p, name in zip(phones, ["甲", "乙", "丙"]):
            await env.join(p, room, name)
        await phones[0].click("hostBtn")
        await asyncio.sleep(7)
        ids = [(await p.ev("window.__welcome"))[-1] for p in phones]
        roster = await host.text("roster")
        env.stop_server()
        await asyncio.sleep(1.5)
        await env.start_server()
        await asyncio.sleep(12)
        ids2 = [(await p.ev("window.__welcome"))[-1] for p in phones]
        check(ids == ids2, f"player ids changed across the restart: {ids} -> {ids2}")
        check(await host.text("roster") == roster, "scoreboard changed across the restart")
        no_errors(host, *phones)


@test
async def test_update():
    """A deploy while pages stay open: they reload into the new version at a quiet moment, same room and player."""
    async with Env() as env:
        host, phone = await env.tab(), await env.tab("phone")
        room = await env.open_room(host)
        await env.join(phone, room, "甲")
        pid = (await phone.ev("window.__welcome"))[-1]
        for t in (host, phone):
            await t.ev("window.__old = 1")
        env.stop_server()
        await asyncio.sleep(1)
        await env.start_server(GOLF_BUILD="next")
        check(await host.wait("!window.__old && document.getElementById('lobby').classList.contains('on')", 20),
              "the lobby did not reload into the new version")
        check((await host.ev("location.search")).startswith(f"?room={room}"), "the reloaded lobby lost its room")
        check(await phone.wait("!window.__old && window.__welcome.length", 20), "the phone did not reload into the new version")
        check((await phone.ev("window.__welcome"))[-1] == pid, "the phone came back as a different player")
        check(await phone.wait("document.getElementById('sGame').classList.contains('on')", 5), "the phone did not join straight back")
        check(await host.wait("document.getElementById('slots').textContent.includes('甲')", 10), "the player is missing from the lobby")
        # mid-game the big screen keeps playing on the old version (it reloads back in the lobby)
        await phone.click("hostBtn")
        check(await phone.wait("document.getElementById('pTurn').classList.contains('on')", 60), "no turn")
        await host.ev("window.__old = 1")
        env.stop_server()
        await asyncio.sleep(1)
        await env.start_server(GOLF_BUILD="third")
        await asyncio.sleep(8)
        check(await host.ev("window.__old === 1"), "the big screen reloaded in the middle of a game")
        no_errors(host, phone)


@test
async def test_isolation():
    """A second big screen opening someone else's room link gets a room of its own: no takeover, no mixing."""
    async with Env() as env:
        a, b, phone = await env.tab(), await env.tab(), await env.tab("phone")
        room = await env.open_room(a)
        await env.join(phone, room, "甲")
        await b.goto(f"{env.base}/?room={room}&mode=online", 4)
        room_b = await b.wait("(location.search.match(/room=(\\w+)/) || [])[1]", 10)
        check(room_b and room_b != room, f"second screen got the same room {room}")
        check("甲" not in await b.text("slots"), "the other screen's player showed up in the new room")
        check("甲" in await a.text("slots"), "the owner's screen lost its player")
        check(not await a.ev("document.getElementById('banner').textContent.includes('another window')")
              and not await a.ev("document.getElementById('banner').textContent.includes('其他視窗')"),
              "the owner's screen was taken over")
        # the lobby shows how many are online across all rooms (1 phone, 2 rooms)
        online = await a.wait("document.getElementById('lobbyOnline').textContent.includes('1 位玩家')"
                              " && document.getElementById('lobbyOnline').textContent", 15)
        check(online and "2 個房間" in online, f"online count wrong: {online!r}")
        # the owner reloading keeps its room
        await a.goto(f"{env.base}/?room={room}&mode=online", 4)
        check(await a.wait(f"location.search.includes('room={room}')", 10), "owner lost its room on reload")
        no_errors(a, b, phone)


@test
async def test_names():
    """Phones that leave the nickname empty are numbered by join order (玩家1, 玩家3); a typed name shows as typed."""
    async with Env() as env:
        host, *phones = [await env.tab()] + [await env.tab("phone") for _ in range(3)]
        room = await env.open_room(host)
        for p, name in zip(phones, ["", "阿明", ""]):
            await env.join(p, room, name)
        names = [await p.wait("document.getElementById('pname').textContent", 5) for p in phones]
        check(names == ["玩家1", "阿明", "玩家3"], f"names: {names}")
        await env.join(phones[2], room, "")   # joining again keeps its own number
        check(await phones[2].wait("document.getElementById('pname').textContent == '玩家3'", 10), "rejoin lost the number")
        # each phone picks its own ball; the big screen's line-up shows them
        for p, ball in zip(phones, ["火箭球", "陀螺球", "雨林球"]):
            sel = f"[...document.querySelectorAll('#choiceBox button[data-type=ball]')].find(b => b.textContent.includes('{ball}'))"
            check(await p.wait(f"!!({sel})", 10), f"no {ball} on the phone")
            await p.ev(f"({sel}).click()")
        lineup = await host.wait("['火箭球', '陀螺球', '雨林球'].every(b => document.getElementById('lineup').textContent.includes(b))"
                                 " && document.getElementById('lineup').textContent", 10)
        check(lineup and all(n in lineup for n in names), f"line-up: {lineup!r}")
        await phones[0].click("hostBtn")
        shots = await play_until(env, phones, lambda: asyncio.sleep(0, False), max_turns=3)
        check(shots == 3, f"the game stalled after {shots} shots")
        slots = await host.text("slots")
        check(all(n in slots for n in names), f"screen roster: {slots!r}")
        # Esc on the big screen: it asks first, then everyone is back in the lobby
        await host.press("Escape", "Escape", 27)
        check(await host.wait("document.getElementById('dlg')?.classList.contains('on')", 5), "End match didn't ask first")
        await host.mouse_click("dlgOk")
        check(await host.wait("document.getElementById('lobby').classList.contains('on')", 10), "the match didn't end")
        check(await phones[0].wait("document.getElementById('hostBtn').textContent.includes('開始')", 10), "the host's phone isn't in the lobby")
        no_errors(host, *phones)


@test
async def test_match():
    """A whole match (Quick 3) ends back in the lobby, same players and balls, ready for the next one."""
    async with Env() as env:
        host, phone = await env.tab(), await env.tab("phone")
        room = await env.open_room(host)
        await env.join(phone, room, "")
        for kind, text in (("course", "快速 3 洞"), ("ball", "陀螺球")):
            sel = f"[...document.querySelectorAll('#choiceBox button[data-type={kind}]')].find(b => b.textContent.includes('{text}'))"
            check(await phone.wait(f"!!({sel})", 10), f"no {text} on the phone")
            await phone.ev(f"({sel}).click()")
            await asyncio.sleep(0.5)
        await phone.click("hostBtn")
        final = "document.getElementById('hostBtn').textContent.includes('回到大廳')"
        shots = await play_until(env, [phone], lambda: phone.ev(final), max_turns=30, timeout=25)
        check(await phone.wait(final, 30), f"no final standings after {shots} shots")
        await phone.click("hostBtn")
        check(await host.wait("document.getElementById('lobby').classList.contains('on')", 10), "the big screen didn't go back to the lobby")
        check(await phone.wait("document.getElementById('hostBtn').textContent.includes('開始')", 10), "the phone didn't get the lobby")
        check(await host.wait("document.getElementById('lineup').textContent.includes('陀螺球')", 5), "the ball pick was lost")
        print(f"      match of {shots} shots, back in the lobby")
        no_errors(host, phone)


@test
async def test_practice():
    """The practice range: its own rules (no par, no score), single player for now (the host; anyone else watches).
    The drill switches on the phone right on the turn: range shots report distance and line, putts are counted;
    the host ends it from the phone."""
    async with Env() as env:
        host, a, b = await env.tab(), await env.tab("phone"), await env.tab("phone")
        room = await env.open_room(host, "practice")
        check(await host.wait("document.getElementById('lobbyCourse').textContent.includes('練習場')", 5), "the practice lobby isn't the range")
        check(await host.ev("document.querySelectorAll('#slots .slot').length") == 1, "the practice lobby has more than one player slot")
        await env.join(a, room, "甲")
        await env.join(b, room, "乙")
        check(await a.wait("document.getElementById('hostBtn').textContent.includes('開始練習')", 10), "no start-practice button")
        check(not await a.ev("!!document.querySelector('#choiceBox button[data-type=course]')"), "course choices in the practice room")
        await a.click("hostBtn")
        turn = "document.getElementById('pTurn').classList.contains('on')"
        check(await a.wait(turn, 30), "the host didn't get the turn")
        check(await host.wait("document.getElementById('hiHole').textContent.includes('練習場')", 5), "the screen doesn't say practice range")
        check(await b.wait("document.getElementById('infoText').textContent.includes('單人')", 5), f"乙 isn't watching: {await b.text('infoText')!r}")
        check(await a.ev("document.getElementById('drillRow').classList.contains('on')"), "no drill switch on the turn")
        check("旗桿" not in await a.text("clubName"), f"a pin distance on the range: {await a.text('clubName')!r}")
        await take_turn(a)
        check(await host.wait("document.getElementById('banner').textContent.includes('公尺')", 20), "no distance after a range shot")
        shot1 = await host.text("banner")
        # the turn comes straight back; switch to putting right there
        check(await a.wait(turn, 20), "no next turn")
        # the swing and flight analysis: on the big screen and on the phone (a tap opens all of it)
        check(await host.wait("document.getElementById('anaPanel').classList.contains('on')", 5), "no analysis panel on the big screen")
        ana = await host.text("anaPanel")
        check("上一球分析" in ana and "飛行" in ana and "最高" in ana, f"analysis panel: {ana!r}")
        check(await a.wait("document.getElementById('anaCard').classList.contains('on')", 5), "no analysis card on the phone")
        await a.click("anaCard")
        check(await a.ev("document.getElementById('anaCard').classList.contains('full') && document.getElementById('anaCard').textContent.includes('力道')"),
              f"the card doesn't open: {await a.text('anaCard')!r}")
        await a.ev("document.getElementById('drPutt').click()")
        check(await a.wait("document.getElementById('clubName').textContent.includes('距離球洞')", 5), "putting didn't put the host on the green with the putter")
        check(await host.wait("document.getElementById('hiLie').textContent.includes('果嶺')", 5), "not on the green")
        # the range's settings: a 10 m putt, rain, a 5 m/s headwind
        await a.click("gear")                        # the range's settings are in the gear's panel
        check(await a.wait("document.getElementById('pracSet').classList.contains('on')", 3), "no settings panel")
        for _ in range(6):
            await a.click("ppPlus")
            await asyncio.sleep(0.05)
        check(await host.wait("document.getElementById('hiDist').textContent.includes('10.0')", 5), f"the putt isn't 10 m: {await host.text('hiDist')!r}")
        # a spot picked on the green map: the middle of the green, 4 m short of the cup
        check(await a.ev("getComputedStyle(document.getElementById('psGreenBox')).display !== 'none'"), "no green map for the putt")
        await a.mouse_click("psGreen")
        check(await host.wait("document.getElementById('hiDist').textContent.includes('4.0')", 5), f"the putt isn't from the spot: {await host.text('hiDist')!r}")
        check(await a.wait("document.getElementById('ppVal').textContent.includes('4.0')", 3), f"the phone doesn't show the spot: {await a.text('ppVal')!r}")
        await a.ev("[...document.querySelectorAll('#psWeather button')].find(b => b.textContent.includes('下雨')).click()")
        for _ in range(3):
            await a.click("wsPlus")
        await a.ev("[...document.querySelectorAll('#psDir button')].find(b => b.textContent === '↓').click()")
        await a.ev("document.querySelector('#psBall button[data-ball=rocket]').click()")
        await asyncio.sleep(1)
        check(await a.ev("document.querySelector('#psBall button[data-ball=rocket]').classList.contains('sel')"), "the ball switch didn't stick")
        check(await host.wait("document.getElementById('weatherTxt').textContent.includes('下雨') && document.getElementById('windTxt').textContent.startsWith('5.0')", 5),
              f"weather/wind not set: {await host.text('weatherTxt')!r} {await host.text('windTxt')!r}")
        await a.click("closeSettings")
        await take_turn(a)
        check(await host.wait("document.getElementById('roster').textContent.includes('推進')", 20), "the putt wasn't counted")
        check(await a.wait(turn, 20), "no turn after the putt")
        check(await a.ev("document.getElementById('drPutt').classList.contains('sel')"), "the drill didn't stay on putting")
        roster = await host.text("roster")
        check("擊球 1 顆" in roster and "推進" in roster and "乙" not in roster, f"practice roster: {roster!r}")
        check(not await b.ev(turn), "the watcher got a turn")
        # the host ends it from the gear's panel (asks first)
        await a.click("gear")                        # ended from the gear's panel
        check(await a.wait("document.getElementById('leaveBtn').textContent.includes('結束練習')", 3), f"no end-practice in the gear: {await a.text('leaveBtn')!r}")
        await a.click("leaveBtn")
        check(await a.wait("document.getElementById('dlg')?.classList.contains('on')", 5), "End practice didn't ask first")
        await a.click("dlgOk")
        check(await host.wait("document.getElementById('lobby').classList.contains('on')", 10), "practice didn't end")
        check(await host.wait("document.getElementById('lineup').textContent.includes('火箭球')", 5), "the ball tried on the range isn't kept")
        print(f"      range shot {shot1!r}; {roster!r}")
        no_errors(host, a, b)


@test
async def test_weather():
    """The host picks the weather on the phone: fog (no aim line), gale (strong wind), chaos (lightning costs a
    stroke); the game plays on in each."""
    async with Env() as env:
        for pick, name in (("fog", "起霧"), ("gale", "狂風"), ("chaos", "渾沌")):
            host, phone = await env.tab(), await env.tab("phone")
            room = await env.open_room(host)
            await env.join(phone, room, "")
            btn = f"[...document.querySelectorAll('#choiceBox button[data-type=weather]')].find(b => b.firstChild.textContent.includes('{name}'))"
            check(await phone.wait(f"!!({btn})", 10), f"no {name} choice on the host's phone")
            await phone.ev(f"({btn}).click()")
            check(await host.wait(f"document.getElementById('lobbyCourse').textContent.includes('{name}')", 10), f"lobby doesn't show {name}")
            check(await phone.ev("document.querySelectorAll('#choiceBox button.sel[data-type=course]').length") == 1, "picking the weather dropped the course pick")
            await phone.click("hostBtn")
            check(await host.wait(f"document.getElementById('weatherTxt').textContent.includes('{name}')", 15), f"HUD doesn't show {name}")
            if pick == "chaos":   # make lightning on a full swing certain; note the phone's alert when it comes
                await host.ev("Math.random = () => 0.05")
                await phone.ev("new MutationObserver(() => { if (document.getElementById('struck').classList.contains('on')) window.__struck = 1; })"
                               ".observe(document.getElementById('struck'), { attributes: true })")
            shots = await play_until(env, [phone], lambda: asyncio.sleep(0, False), max_turns=2)
            check(shots == 2, f"{name}: the game stalled after {shots} shots")
            wind = await host.text("windTxt")
            if pick != "fog":
                check(float(re.findall(r"[\d.]+", wind)[0]) >= 5, f"{name} wind only {wind!r}")
            if pick == "chaos":
                card = await host.text("roster")
                total = re.search(r"— (\d+)", card)
                check(total and int(total.group(1)) > shots, f"no lightning penalty after {shots} shots: {card!r}")
                check(await phone.ev("window.__struck === 1"), "the struck player's phone showed no alert")
                print(f"      lightning: {card!r}")
            print(f"      {name}: wind {wind}")
            no_errors(host, phone)


@test
async def test_volcano():
    """On Ember Isle the volcano can erupt between turns: the camera looks at it, and everyone still on the hole
    takes a stroke (the phone says so); then play goes on."""
    async with Env() as env:
        host, phone = await env.tab(), await env.tab("phone")
        room = await env.open_room(host)
        await env.join(phone, room, "")
        sel = "[...document.querySelectorAll('#choiceBox button[data-type=course]')].find(b => b.textContent.includes('餘燼島'))"
        check(await phone.wait(f"!!({sel})", 10), "no Ember Isle on the phone")
        await phone.ev(f"({sel}).click()")
        await asyncio.sleep(0.5)
        await phone.click("hostBtn")
        check(await host.wait("document.getElementById('hud').classList.contains('on')", 15), "the round didn't start")
        await host.ev("Math.random = () => 0.05")          # the eruption certain, at the first change of turn
        await phone.ev("new MutationObserver(() => { const s = document.getElementById('struck'); if (s.classList.contains('on') && s.classList.contains('lava')) window.__lava = 1; })"
                       ".observe(document.getElementById('struck'), { attributes: true })")
        shots = await play_until(env, [phone], lambda: phone.ev("window.__lava === 1"), max_turns=2)
        check(await phone.wait("window.__lava === 1", 10), f"no eruption alert on the phone after {shots} shots")
        check(await host.wait("document.getElementById('banner').textContent.includes('火山爆發')", 5), "no eruption banner")
        card = await host.text("roster")
        total = re.search(r"— (\d+)", card)
        check(total and int(total.group(1)) > shots, f"no stroke added after {shots} shot(s): {card!r}")
        await phone.ev("window.__lava = 0")
        more = await play_until(env, [phone], lambda: asyncio.sleep(0, False), max_turns=1)
        check(more == 1, "the game stalled after the eruption")
        await asyncio.sleep(3)
        check(await phone.ev("window.__lava") == 0, "erupted twice on one hole")
        print(f"      erupted after {shots} shot(s): {card!r}")
        no_errors(host, phone)


@test
async def test_leave():
    """Leaving mid-game, the turn moving on, an empty game disbanding, and the lobby's back arrow."""
    async with Env() as env:
        host, view = await env.tab(), await env.tab()
        phones = [await env.tab("phone") for _ in range(3)]
        room = await env.open_room(host)
        await view.goto(f"{env.base}/watch?room={room}", 3)
        for p, name in zip(phones, ["甲", "乙", "丙"]):
            await env.join(p, room, name)
        await phones[0].click("hostBtn")
        await asyncio.sleep(7)
        turn = [await p.ev("document.getElementById('pTurn').classList.contains('on')") for p in phones]
        cur = turn.index(True)
        other = next(i for i in range(3) if i != cur)
        last = next(i for i in range(3) if i not in (cur, other))
        await phones[other].click_confirm("leaveBtn")
        await asyncio.sleep(2)
        check(await phones[other].ev("document.getElementById('sJoin').classList.contains('on')"), "leaver not back on the join screen")
        left = await phones[other].ev("[document.getElementById('roomIn').value, location.search]")
        check(left == ["", ""], f"room number not cleared after leaving: {left}")
        check("甲乙丙"[other] not in await host.text("roster"), "leaver still on the host scoreboard")
        check("甲乙丙"[other] not in await view.text("roster"), "leaver still on the viewer scoreboard")
        await phones[cur].click_confirm("leaveBtn")
        check(await phones[last].wait("document.getElementById('pTurn').classList.contains('on')", 10),
              "turn did not pass on after the current player left")
        await phones[last].click_confirm("leaveBtn")
        check(await host.wait("document.getElementById('lobby').classList.contains('on')", 10), "empty game did not disband")
        check(await view.wait("document.getElementById('lobby').classList.contains('on')", 10), "viewer not back in the lobby")
        await phones[0].ev(f"document.getElementById('roomIn').value = '{room}'")
        await phones[0].click("joinBtn")
        await asyncio.sleep(3)
        await host.ev("window.__samePage = 1")
        await host.click_confirm("homeBtn")
        check(await host.wait("document.getElementById('modePick').classList.contains('on')", 10), "back arrow did not go home")
        check(await host.ev("window.__samePage === 1 && location.search === ''"), "going home reloaded the page or kept the room in the address")
        check(await phones[0].wait("document.getElementById('sJoin').classList.contains('on')", 10), "phone not back on the join screen when the room closed")
        closed = await phones[0].ev("[document.getElementById('roomIn').value, location.search]")
        check(closed == ["", ""], f"room number not cleared when the room closed: {closed}")
        check(await view.wait("location.pathname === '/' && document.getElementById('modePick').classList.contains('on')", 10),
              "viewer not back on the start screen when the room closed")
        # the same page opens a new room straight away, and a phone can join it
        await host.click("mPlay")
        await host.click("mCreate")
        room2 = await host.wait("(location.search.match(/room=([^&]+)/) || [])[1]", 15)
        check(room2 and room2 != room, f"no new room after going home: {room2}")
        await env.join(phones[1], room2, "丁")
        check(await host.wait("document.getElementById('slots').textContent.includes('丁')", 10), "new room's lobby did not show the player")
        no_errors(host, view, *phones)


@test
async def test_smooth():
    """No shader compiles mid-turn, and the next hole is ready before the host moves on (no long stall)."""
    async with Env() as env:
        host, phone = await env.tab(), await env.tab("phone")
        room = await env.open_room(host)
        await env.join(phone, room, "測")
        await phone.click("hostBtn")
        check(await phone.wait("document.getElementById('pTurn').classList.contains('on')", 60), "no first turn")
        t_turn = await host.ev("performance.now()")
        await play_until(env, [phone], lambda: host.ev("document.getElementById('scorecard').classList.contains('on')"))
        check(await host.ev("document.getElementById('scorecard').classList.contains('on')"), "hole was not finished")
        t_card = await host.ev("performance.now()")
        links = [t for t in await host.ev("window.__sh") if t_turn < t < t_card]
        check(not links, f"{len(links)} shader compile(s) during play (should all happen in the hole intro)")
        await asyncio.sleep(3)                  # the next hole's ground is prepared in the background meanwhile
        await phone.wait("document.getElementById('hostBtn').style.display !== 'none'", 10)
        t0 = await host.ev("performance.now()")
        await phone.click("hostBtn")
        await asyncio.sleep(6)
        frames = [d for t, d in await host.ev("window.__f") if t > t0]
        worst = max(frames) if frames else 0
        print(f"      hole change: worst frame {worst:.0f} ms, median frame {sorted(frames)[len(frames) // 2]:.1f} ms")
        check(worst < 400, f"hole change stalled for {worst:.0f} ms")
        no_errors(host, phone)


@test
async def test_power():
    """Frame caps and sensors: ~30 fps in the lobby and while a player stands thinking, full rate while they
    aim; phone sensors only on its own turn."""
    async with Env() as env:
        host = await env.tab()
        phones = [await env.tab("phone") for _ in range(2)]
        room = await env.open_room(host)

        async def rate(tab, secs=3):
            c0 = await tab.ev("window.__clears"); await asyncio.sleep(secs)
            return (await tab.ev("window.__clears") - c0) / secs

        lobby = await rate(host)
        for p, name in zip(phones, ["甲", "乙"]):
            await env.join(p, room, name)
        await asyncio.sleep(3)   # past the phones' 2 s sensor probe
        idle = [await p.ev("window.__sensors.devicemotion") for p in phones]
        check(idle == [0, 0], f"phone sensors running in the lobby: {idle}")
        await phones[0].click("hostBtn")
        turn = None
        for _ in range(60):
            turn = [await p.ev("document.getElementById('pTurn').classList.contains('on')") for p in phones]
            if any(turn):
                break
            await asyncio.sleep(0.5)
        check(any(turn), "no turn started")
        await asyncio.sleep(1)
        me = phones[turn.index(True)]
        await me.ev("document.getElementById('aimR').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))")
        playing = await rate(host, 2)
        await me.ev("document.getElementById('aimR').dispatchEvent(new PointerEvent('pointerup', { bubbles: true }))")
        sensors = [await p.ev("window.__sensors.devicemotion") for p in phones]
        check(sensors == [1 if t else 0 for t in turn], f"sensors should be on only for the player whose turn it is: {sensors}, turn {turn}")
        await asyncio.sleep(2)   # hands off the phone for a moment
        thinking = await rate(host, 2)
        # the screen clears twice per drawn frame (shadow map + picture)
        print(f"      draws/s: lobby {lobby / 2:.0f}, aiming {playing / 2:.0f}, thinking {thinking / 2:.0f}")
        check(lobby / 2 < 40, f"lobby not capped to ~30 fps ({lobby / 2:.0f})")
        check(playing / 2 > 45, f"aiming not at full rate ({playing / 2:.0f})")
        check(thinking / 2 < 40, f"a player standing still not capped to ~30 fps ({thinking / 2:.0f})")
        no_errors(host, *phones)


@test
async def test_scan():
    """QR scan on the phone: a camera pointed at the big screen's join code joins that room straight away
    (decoded with jsQR, as on iPhones), and the camera is switched off."""
    import base64
    import io
    import qrcode
    import qrcode.image.svg
    async with Env() as env:
        room = await env.open_room(await env.tab())
        buf = io.BytesIO()
        qrcode.make(f"{env.base}/play?room={room}", image_factory=qrcode.image.svg.SvgPathFillImage).save(buf)
        svg = base64.b64encode(buf.getvalue()).decode()
        cam = await env.tab("display", 640, 480)             # draws the code to make the fake camera's picture
        await cam.goto(env.base + "/online", 0.5)
        await cam.ev("document.documentElement.innerHTML = '<body style=\"margin:0;background:#fff;display:flex;"
                     "align-items:center;justify-content:center;height:480px\"><img src=\"data:image/svg+xml;base64,"
                     + svg + "\" style=\"height:300px\"></body>'")
        await asyncio.sleep(0.5)
        frame = base64.b64decode((await cam.call("Page.captureScreenshot", format="jpeg", quality=90))["result"]["data"])
        video = env.tmp / "qr.mjpeg"
        video.write_bytes(frame * 30)
        phone = await env.tab("phone", flags=["--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream",
                                               f"--use-file-for-fake-video-capture={video}"])
        await phone.goto(env.base + "/play", 2)
        check(await phone.ev("getComputedStyle(document.getElementById('scanBtn')).display !== 'none'"), "no scan button")
        await phone.ev("document.getElementById('nameIn').value = '掃'")
        await phone.click("scanBtn")
        check(await phone.wait("window.__welcome.length", 20), "scanning did not join the room")
        check(await phone.ev("location.search") == f"?room={room}", f"joined the wrong room: {await phone.ev('location.search')}")
        check(await phone.ev("document.getElementById('sGame').classList.contains('on')"), "not on the game screen after scanning")
        check(await phone.ev("!document.getElementById('scanVideo').srcObject"), "camera left on after scanning")
        await phone.goto(f"{env.base}/play?room={room}", 2)      # came in through the QR link: nothing to scan
        check(await phone.ev("getComputedStyle(document.getElementById('scanBtn')).display === 'none'"), "scan button shown with a room in the link")
        no_errors(phone)


GYRO_SWING = r"""
(async (axis, beta, gamma, back, downT, twist) => {
  // Sensor readings of a swing. The phone is held as the club's grip, tilted as the orientation (beta, gamma)
  // says; the club turns `back` degrees about `axis` (phone coordinates at address, fixed in space) in 0.8 s,
  // pauses at the top and comes down speeding up (2 * back / downT deg/s at the ball), while the forearms
  // turn the phone `twist` degrees about its long axis (the shaft) on the way down: the face at the ball.
  const tick = () => new Promise(r => setTimeout(r, 16));
  const orient = () => window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta, gamma }));
  const n = Math.hypot(...axis), ax = axis.map(v => v / n), D = Math.PI / 180;
  const send = (rate, ph = 0, phd = 0) => {   // the swing axis, seen from a phone turned `ph` degrees about its long axis
    const c = Math.cos(ph * D), s = Math.sin(ph * D);
    window.dispatchEvent(new DeviceMotionEvent('devicemotion', { interval: 16, rotationRate: {
      beta: rate * (ax[0] * c - ax[2] * s), gamma: rate * ax[1] + phd, alpha: rate * (ax[0] * s + ax[2] * c) } }));
  };
  const pad = document.getElementById('pad'), r = pad.getBoundingClientRect();
  document.getElementById('lastShot').textContent = '';
  pad.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: r.x + r.width / 2, clientY: r.y + r.height * 0.75, pointerId: 1 }));
  for (let i = 0; i < 20; i++) { send(0); orient(); await tick(); }
  const T1 = 0.8, t1 = performance.now();
  for (;;) { const t = (performance.now() - t1) / 1000; if (t > T1) break; send(back * Math.PI / 2 / T1 * Math.sin(Math.PI * t / T1)); await tick(); }
  for (let i = 0; i < 6; i++) { send(0); await tick(); }
  const t2 = performance.now();
  for (;;) {
    const t = (performance.now() - t2) / 1000, u = t / downT;
    if (u > 1.6) break;
    send(-2 * back * u / downT, twist * u * u, 2 * twist * u / downT);
    await tick();
  }
  pad.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 }));
  await new Promise(r => setTimeout(r, 300));
  return document.getElementById('lastShot').textContent;
})
"""

BODY_SWING = r"""
(async (o) => {
  // Sensor readings of a swing as a body makes it. World: x = toward the target, y = up, z = toward the ball.
  // The shoulders turn `turn` degrees about the spine (leaning 35° over the ball) and are at `turnImp` at the
  // ball; the arms swing `arm` degrees from the shoulders (hands `Rarm` m out) in a plane 60° off the ground;
  // the wrists add `cock` degrees by the top and give it back late in the downswing (from `rel` of its `Td`
  // s); the forearms roll the face `roll` degrees open and back. The phone is the grip, its sensor `off` m
  // down the shaft. Readings every ~16 ms - gyro, acceleration with and without gravity - but none in the
  // last `gap` s before the ball (the page busy for a moment).
  const { turn = 0, turnImp = 0, arm = 110, cock = 0, rel = 0.5, roll = 0, Td = 0.3, Rarm = 0.6, off = 0.05, gap = 0 } = o;
  const D = Math.PI / 180, Tb = 0.85, pause = 0.08, tBall = Tb + pause + Td;
  const add = (a, b) => a.map((v, i) => v + b[i]), mul = (a, k) => a.map(v => v * k), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const rot = (k, th, v) => { const c = Math.cos(th), s = Math.sin(th); return add(add(mul(v, c), mul(cross(k, v), s)), mul(k, dot(k, v) * (1 - c))); };
  const sm = (x) => x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x);
  const al = 60 * D, d0 = [0, -Math.sin(al), Math.cos(al)], A = [0, -Math.cos(al), -Math.sin(al)], S = [0, Math.cos(35 * D), Math.sin(35 * D)];
  const arm0 = mul([0, -1, 0.25], 1 / Math.hypot(1, 0.25)), cols = [[1, 0, 0], mul(d0, -1), mul(A, -1)];   // phone x, y, z at address
  const ang = (t) => {                                // shoulder turn, arms, wrists, forearm roll (degrees) at time t
    if (t < 0) return [0, 0, 0, 0];
    if (t < Tb) { const u = (1 - Math.cos(Math.PI * t / Tb)) / 2; return [turn * u, arm * u, cock * sm(t / Tb * 1.4 - 0.4), roll * u]; }
    const u = (t - Tb - pause) / Td;
    if (u < 0) return [turn, arm, cock, roll];
    if (u <= 1) return [turn + (turnImp - turn) * sm(u), arm * (1 - u * u), u < rel ? cock : cock * (1 - ((u - rel) / (1 - rel)) ** 2), roll * (1 - u * u)];
    const v = (u - 1) * Td, k = Math.max(0, v - v * v / 0.5);          // follow-through, slowing down
    return [turnImp, -2 * arm / Td * k, -2 * cock / ((1 - rel) * Td) * k, 0];
  };
  const frame = (t) => { const [b, a, c, r] = ang(t).map(x => x * D); return cols.map(v => rot(S, -b, rot(A, a + c, rot(d0, r, v)))); };
  const pos = (t) => { const [b, a] = ang(t).map(x => x * D); return add(rot(S, -b, rot(A, a, mul(arm0, Rarm))), mul(frame(t)[1], -off)); };
  const sample = (t, h = 1e-3) => {
    const f = frame(t), f1 = frame(t + h), f0 = frame(t - h);
    const w = mul(f.reduce((s, e, i) => add(s, cross(e, mul(add(f1[i], mul(f0[i], -1)), 1 / (2 * h)))), [0, 0, 0]), 0.5 / D);
    const acc = mul(add(add(pos(t + h), pos(t - h)), mul(pos(t), -2)), 1 / (h * h));
    const [wx, wy, wz] = f.map(e => dot(e, w)), [ax, ay, az] = f.map(e => dot(e, acc)), [gx, gy, gz] = f.map(e => e[1] * 9.81);
    return { interval: 16, rotationRate: { beta: wx, gamma: wy, alpha: wz }, acceleration: { x: ax, y: ay, z: az },
             accelerationIncludingGravity: { x: ax + gx, y: ay + gy, z: az + gz } };
  };
  const up = cols.map(c => c[1]), beta = Math.asin(up[1]) / D, gamma = Math.atan2(-up[0], up[2]) / D;
  const tick = () => new Promise(r => setTimeout(r, 16));
  const pad = document.getElementById('pad'), r = pad.getBoundingClientRect();
  document.getElementById('lastShot').textContent = '';
  pad.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: r.x + r.width / 2, clientY: r.y + r.height * 0.75, pointerId: 1 }));
  for (let i = 0; i < 20; i++) {
    window.dispatchEvent(new DeviceMotionEvent('devicemotion', sample(-1)));
    window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta, gamma }));
    await tick();
  }
  const t0 = performance.now();
  for (;;) {
    const t = (performance.now() - t0) / 1000;
    if (t > tBall + Td * 1.5) break;
    if (!(t > tBall - gap && t < tBall)) window.dispatchEvent(new DeviceMotionEvent('devicemotion', sample(t)));
    await tick();
  }
  pad.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 }));
  await new Promise(r => setTimeout(r, 300));
  return document.getElementById('lastShot').textContent;
})
"""


async def motion_swing(phone, js, putter=False):
    """On the phone's next turn, in motion mode with a full club (or the putter), run the swing script `js`;
    returns the shot line it leaves, once the ball is away."""
    check(await phone.wait("document.getElementById('pTurn').classList.contains('on')", 60), "no turn")
    await asyncio.sleep(1.0)
    await phone.ev("window.dispatchEvent(new DeviceMotionEvent('devicemotion', { rotationRate: { alpha: 0, beta: 0, gamma: 0 }, interval: 16 }));"
                   "document.getElementById('modeMotion').click()")
    for _ in range(14):                     # the putter, or a full club (near the green it starts on the putter)
        if bool(re.search("距離球洞|to the hole", await phone.text("clubName"))) == putter:
            break
        await phone.ev("document.getElementById('clubNext').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))")
        await asyncio.sleep(0.3)
    txt = await phone.ev(js) or ""
    await phone.wait("!document.getElementById('pTurn').classList.contains('on')", 10)   # the ball is away
    return txt


AIM_TURN = r"""
(async (withOrient = true) => {
  // Holding the turn button (the pad's top half), the phone upright as the grip, turn on the spot 24° to the
  // left - with a wobble about a level axis as hands have - stand still and let go. withOrient false: no
  // orientation events (some phones are slow with them); "up" then comes from gravity.
  const tick = () => new Promise(r => setTimeout(r, 16));
  const motion = (g, b = 0) => window.dispatchEvent(new DeviceMotionEvent('devicemotion', { interval: 16, rotationRate: { alpha: 0, beta: b, gamma: g },
    accelerationIncludingGravity: { x: 0, y: 9.81, z: 0 }, acceleration: { x: 0, y: 0, z: 0 } }));
  const orient = () => withOrient && window.dispatchEvent(new DeviceOrientationEvent('deviceorientation', { alpha: 0, beta: 90, gamma: 0 }));
  if (!withOrient) await new Promise(r => setTimeout(r, 700));
  const pad = document.getElementById('pad'), r = pad.getBoundingClientRect();
  pad.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: r.x + r.width / 2, clientY: r.y + r.height * 0.25, pointerId: 1 }));
  for (let i = 0; i < 20; i++) { motion(0); orient(); await tick(); }
  const t0 = performance.now();
  while (performance.now() - t0 < 600) { const t = performance.now() - t0; motion(40, 25 * Math.sin(t / 40)); orient(); await tick(); }
  for (let i = 0; i < 30; i++) { motion(0); orient(); await tick(); }
  pad.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerId: 1 }));
  return document.getElementById('lastShot').textContent;
})
"""


@test
async def test_aim():
    """Motion mode: hold the pad's top half and turn on the spot to aim (no ◀ ▶ there); it fires no shot, and
    a swing on the bottom half right after counts. Touch mode has the ◀ ▶ buttons."""
    async with Env() as env:
        host, phone = await env.tab(), await env.tab("phone")
        room = await env.open_room(host)
        await env.join(phone, room, "")
        await phone.click("hostBtn")
        count = "['ws', 'dc'].reduce((n, c) => n + (window.__msg[c]['%s'] || 0), 0)"
        js = (f"(async () => {{ const a = await ({AIM_TURN})(true) + await ({AIM_TURN})(false); window.__aimTxt = a;"
              f" return await ({GYRO_SWING})([1, 0, 0], 90, 0, 150, 0.28, 0); }})()")
        a0 = await host.ev(count % "aim")
        shot = await motion_swing(phone, js)
        turned, aiming = await host.ev(count % "aim") - a0, await host.ev(count % "aiming")
        check(not await phone.ev("window.__aimTxt"), f"turning to aim fired a shot: {await phone.ev('window.__aimTxt')!r}")
        check(turned >= 12 and aiming >= 4, f"turning on the spot didn't aim (twice, with and without orientation): {turned} aim, {aiming} aiming messages")
        p = re.search(r"(\d+)%", shot)
        check(p and int(p.group(1)) >= 60, f"the swing after aiming: {shot!r}")
        check(await phone.ev("document.getElementById('aimRow').classList.contains('off')"), "◀ ▶ shown in motion mode")
        await phone.ev("document.getElementById('modeTouch').click()")
        check(not await phone.ev("document.getElementById('aimRow').classList.contains('off')"), "no ◀ ▶ in touch mode")
        print(f"      {turned} aim steps from two 24° turns; then {shot!r}")
        no_errors(host, phone)


@test
async def test_map():
    """The player on the turn opens the big map on the screen from the phone (in both control modes), closes it
    again; the swing closes it too. Nobody else has the button."""
    async with Env() as env:
        host, phone, other = await env.tab(), await env.tab("phone"), await env.tab("phone")
        room = await env.open_room(host)
        await env.join(phone, room, "甲")
        await env.join(other, room, "乙")
        await phone.click("hostBtn")
        turn = "document.getElementById('pTurn').classList.contains('on')"
        check(await phone.wait(turn, 30) or await other.wait(turn, 1), "no turn")
        me, them = (phone, other) if await phone.ev(turn) else (other, phone)
        check(not await them.ev(turn), "two phones on the turn")
        big = "document.getElementById('minimap').classList.contains('big')"
        tap = "document.getElementById('mapBtn').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0 }))"
        for mode in ("modeMotion", "modeTouch"):
            await me.ev(f"document.getElementById('{mode}').click()")
            await asyncio.sleep(0.3)
            if await me.ev("document.getElementById('dlg')?.classList.contains('on')"):
                await me.click("dlgOk")      # (headless: no motion sensors here, the phone says so)
            check(await me.ev("getComputedStyle(document.getElementById('mapBtn')).display !== 'none'"), f"no map button in {mode}")
            await me.ev(tap)
            check(await host.wait(big, 5), f"the map didn't open ({mode})")
            await asyncio.sleep(0.6)
            h = await host.ev("document.getElementById('minimap').getBoundingClientRect().height")
            w = await host.ev("document.getElementById('minimap').width")
            check(h > 400 and w >= 300, f"the big map is small: {h} px tall, canvas {w} px wide")
            check(await me.ev("document.getElementById('mapBtn').classList.contains('sel')"), "the button doesn't show it's open")
            await me.ev(tap)
            check(await host.wait(f"!{big}", 5), f"the map didn't close ({mode})")
        await me.ev(tap)
        check(await host.wait(big, 5), "the map didn't open again")
        await host.shot(str(env.tmp / "map.png"))
        check(await take_turn(me), "no swing")
        check(await host.wait(f"!{big}", 10), f"the swing didn't close the map: {await me.text('lastShot')!r} {await host.text('hiDist')!r} {await me.ev('document.querySelector(\".screen.on\")?.id')}")
        print(f"      big map {h:.0f} px tall, canvas {w} px; closed by the swing")
        no_errors(host, phone, other)


@test
async def test_grip():
    """Motion swings: the same swing gives the same power however the phone sits in the hands (its back or
    its side against the body, or anything between); the face reads the same either way, also on a tilted
    swing plane (read as the club meets the ball, not a sensor tick before); a left-hander's swing is
    recognised, and the same face turn sends the ball the same way (open for them); a short, slow putt registers."""
    async with Env() as env:
        host, phone = await env.tab(), await env.tab("phone")
        room = await env.open_room(host)
        await env.join(phone, room, "握")
        await phone.click("hostBtn")

        async def swing(axis, beta=90, gamma=0, back=150, down_t=0.28, twist=0, putter=False):
            txt = await motion_swing(phone, f"({GYRO_SWING})({json.dumps(axis)}, {beta}, {gamma}, {back}, {down_t}, {twist})", putter)
            power, face = re.search(r"(\d+)%", txt), re.search(r"(開|關|open|closed) ?(\d+)°", txt)
            check(power and face, f"no shot from a swing about {axis}: {txt!r}")
            return int(power.group(1)), face.group(1), int(face.group(2)), txt

        # upright phone, vertical swing plane: back against the body (turns about the phone's z), side
        # against it (x), in between; then an iron's plane (shaft 30° off vertical), back and side, the
        # forearms turning the face 8° about the shaft on the way down (8° * cos 30° about the vertical)
        shots = [await swing(axis) for axis in ([0, 0, 1], [1, 0, 0], [0.7, 0, 0.7])]
        shots += [await swing([0, 0, -1], 60, 0, twist=8), await swing([1, 0, 0], 60, 90, twist=8)]
        powers = [x[0] for x in shots]
        print(f"      power by grip: {powers}; face turned 8°: {[f'{x[1]} {x[2]}°' for x in shots[3:]]}")
        check(all(100 <= p <= 115 for p in powers) and max(powers) - min(powers) <= 6,
              f"power depends on the grip: {[x[3] for x in shots]}")
        check(all(x[2] <= 1 for x in shots[:3]), f"a square face read as turned: {[x[3] for x in shots[:3]]}")
        check(all(5 <= x[2] <= 9 for x in shots[3:]) and shots[3][1] == shots[4][1],
              f"face turned 8° about the shaft (6.9° about the vertical) read differently: {[x[3] for x in shots[3:]]}")
        lefty = await swing([0, 0, 1], 60, 0, twist=8)            # a left-hander: back the other way round
        check(100 <= lefty[0] <= 115 and 5 <= lefty[2] <= 9 and lefty[1] in ("開", "open")
              and ("←" in lefty[3]) == ("←" in shots[3][3]),
              f"left-hander's face turned 8° (the ball goes the same way, an open face for them): {lefty[3]!r} vs {shots[3][3]!r}")
        putt = await swing([0.7, 0, 0.7], back=8, down_t=0.4, putter=True)
        check(17 <= putt[0] <= 25, f"short putt (8° back, 40°/s at the ball = 21%): {putt[3]!r}")
        tap = await swing([0.7, 0, 0.7], back=4, down_t=0.4, putter=True)
        check(8 <= tap[0] <= 17, f"a gentle tap (4° back, 20°/s at the ball = 12%) didn't register: {tap[3]!r}")
        no_errors(host, phone)


@test
async def test_swing():
    """Motion swings as a body makes them - shoulders turn, arms swing, wrists cock and release, forearms
    roll, and the phone's acceleration comes too: a hard full swing reaches full power, also when the page
    misses the readings for the last 0.2 s before the ball; an easy one lands in between; a flick of the
    wrists (the phone spins as fast, the hands hardly move) is held back and says why."""
    async with Env() as env:
        host, phone = await env.tab(), await env.tab("phone")
        room = await env.open_room(host)
        await env.join(phone, room, "揮")
        await phone.click("hostBtn")

        async def swing(**o):
            txt = await motion_swing(phone, f"({BODY_SWING})({json.dumps(o)})")
            power = re.search(r"(\d+)%", txt)
            check(power, f"no shot from {o}: {txt!r}")
            return int(power.group(1)), txt

        full = dict(turn=80, turnImp=-20, arm=110, cock=80, roll=30)
        hard, missed = await swing(**full), await swing(**full, gap=0.2)
        easy = await swing(turn=40, turnImp=-10, arm=80, cock=40, Td=0.45)
        flick = await swing(arm=0, cock=95, rel=0, Td=0.12, Rarm=0, off=0.08)
        print(f"      hard: {hard[1]}; readings missed: {missed[0]}%; easy: {easy[0]}%; wrist flick: {flick[1]}")
        check(hard[0] >= 100 and re.search("手速|hands", hard[1]), f"hard full swing: {hard[1]!r}")
        check(missed[0] >= 100, f"hard full swing, the last 0.2 s before the ball unread: {missed[1]!r}")
        check(50 <= easy[0] <= 99, f"easy swing: {easy[1]!r}")
        check(flick[0] <= 45 and re.search("手腕|wrists", flick[1]), f"wrist flick: {flick[1]!r}")
        no_errors(host, phone)

async def main(names):
    unknown = [n for n in names if n not in TESTS]
    if unknown:
        sys.exit(f"unknown test(s): {unknown}; choose from {list(TESTS)}")
    failed = []
    for name in names or TESTS:
        t0 = time.monotonic()
        print(f"{name} ...", flush=True)
        try:
            await TESTS[name]()
            print(f"  PASS  {name} ({time.monotonic() - t0:.0f} s)")
        except Exception as e:
            failed.append(name)
            print(f"  FAIL  {name}: {e}")
            if not isinstance(e, AssertionError):
                traceback.print_exc()
    print(f"\n{len(names or TESTS) - len(failed)} passed, {len(failed)} failed" + (f": {failed}" if failed else ""))
    return 1 if failed else 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")    # page text (e.g. ✔) on a non-UTF-8 console
    sys.exit(asyncio.run(main(sys.argv[1:])))
