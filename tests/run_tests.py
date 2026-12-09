"""End-to-end tests: a real server, a big screen, viewer screens and phones in headless Chrome.

    python tests/run_tests.py                 # everything (about 4 minutes)
    python tests/run_tests.py rooms leave     # just these

Needs Chrome (or set CHROME=<path>) and the server's requirements. Each test starts its own server on a
free port and cleans up its temporary files. Exit code 0 = all passed.
"""
import asyncio
import json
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
        await phones[other].click("leaveBtn")
        await asyncio.sleep(2)
        check(await phones[other].ev("document.getElementById('sJoin').classList.contains('on')"), "leaver not back on the join screen")
        check("甲乙丙"[other] not in await host.text("roster"), "leaver still on the host scoreboard")
        check("甲乙丙"[other] not in await view.text("roster"), "leaver still on the viewer scoreboard")
        await phones[cur].click("leaveBtn")
        check(await phones[last].wait("document.getElementById('pTurn').classList.contains('on')", 10),
              "turn did not pass on after the current player left")
        await phones[last].click("leaveBtn")
        check(await host.wait("document.getElementById('lobby').classList.contains('on')", 10), "empty game did not disband")
        check(await view.wait("document.getElementById('lobby').classList.contains('on')", 10), "viewer not back in the lobby")
        await phones[0].click("joinBtn")
        await asyncio.sleep(3)
        await host.click("homeBtn")
        check(await host.wait("document.getElementById('modePick').classList.contains('on')", 10), "back arrow did not go home")
        check(await phones[0].wait("document.getElementById('joinErr').textContent", 10), "phone not told the room closed")
        check(await view.wait("location.search.includes('msg=closed')", 10), "viewer not told the room closed")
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
    """Frame caps and sensors: ~30 fps in the lobby, full rate in a turn; phone sensors only on its own turn."""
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
        playing = await rate(host)
        sensors = [await p.ev("window.__sensors.devicemotion") for p in phones]
        check(sensors == [1 if t else 0 for t in turn], f"sensors should be on only for the player whose turn it is: {sensors}, turn {turn}")
        # the screen clears twice per drawn frame (shadow map + picture)
        print(f"      draws/s: lobby {lobby / 2:.0f}, during a turn {playing / 2:.0f}")
        check(lobby / 2 < 40, f"lobby not capped to ~30 fps ({lobby / 2:.0f})")
        check(playing / 2 > 45, f"turn not at full rate ({playing / 2:.0f})")
        no_errors(host, *phones)


@test
async def test_push():
    """Turn alerts: a player in another app gets a real Web Push (through the browser's push service) when
    their turn comes; a player looking at the game doesn't. Needs internet access."""
    sub = "navigator.serviceWorker.ready.then(r => r.pushManager.getSubscription()).then(s => s && s.endpoint)"
    # headless Chrome doesn't keep notifications: record what the service worker would show
    spy = "self.__shown = []; self.registration.showNotification = (t, o) => (self.__shown.push([t, o.body, o.data]), Promise.resolve()); 1"
    async with Env() as env:
        host = await env.tab()
        phones = [await env.tab("phone") for _ in range(2)]
        for p in phones:
            await p.call("Browser.grantPermissions", origin=env.base, permissions=["notifications"])
        room = await env.open_room(host)
        for p, name in zip(phones, ["甲", "乙"]):
            await env.join(p, room, name)
        subs = [await p.wait(sub, 25) for p in phones]
        check(all(subs), f"phones did not subscribe to push: {subs}")
        sws = [await p.service_worker() for p in phones]
        for p, s in zip(phones, sws):
            await p.sw_ev(s, spy)
        away = phones[1]                       # switches to another app
        await away.ev("Object.defineProperty(document, 'visibilityState', { get: () => 'hidden' });"
                      "Object.defineProperty(document, 'hidden', { get: () => true });"
                      "document.dispatchEvent(new Event('visibilitychange'))")
        await phones[0].click("hostBtn")
        turn = "document.getElementById('pTurn').classList.contains('on')"
        for _ in range(60):
            if await take_turn(phones[0]):
                await asyncio.sleep(9)
            if await away.ev(turn):
                break
            await asyncio.sleep(1)
        check(await away.ev(turn), "the away player's turn never came")
        shown = []
        for _ in range(30):
            shown = json.loads(await away.sw_ev(sws[1], "JSON.stringify(self.__shown)") or "[]")
            if shown:
                break
            await asyncio.sleep(1)
        check(shown and shown[0][2]["url"] == f"/play?room={room}", f"no turn notification for the away player: {shown}")
        here = json.loads(await phones[0].sw_ev(sws[0], "JSON.stringify(self.__shown)") or "[]")
        check(not here, f"the player watching the game was notified: {here}")
        no_errors(host, *phones)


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
    sys.exit(asyncio.run(main(sys.argv[1:])))
