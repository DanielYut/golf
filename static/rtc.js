// Direct peer-to-peer links (WebRTC data channels) between the big screen and each phone / viewer screen.
// The server only relays the short setup messages; game traffic then skips the server, which cuts the
// phone -> screen delay from a trip through the server to a direct hop (a few ms on the same Wi-Fi).
// If a link can't be made (some networks block it), callers keep using the WebSocket.
(() => {
  const ICE = [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }];
  const OPEN_TIMEOUT = 10000, RETRY = 4000;
  const ok = typeof RTCPeerConnection === 'function';

  function wireChannel(dc, onMessage, onOpen, onClose) {
    dc.onopen = onOpen;
    dc.onclose = onClose;
    dc.onerror = onClose;
    dc.onmessage = (e) => { let m; try { m = JSON.parse(e.data); } catch { return; } onMessage(m); };
  }
  // 'g': reliable and ordered (state, shots). 'p': unordered, no resends (live pose: only the newest matters,
  // and a lost packet must not hold up the ones after it).
  const FAST = { ordered: false, maxRetransmits: 0 };
  const sendOn = (dc, msg) => {
    if (!dc || dc.readyState !== 'open') return false;
    try { dc.send(JSON.stringify(msg)); return true; } catch { return false; }
  };

  /** Phone or viewer side: makes the offer, retries while the screen is reachable. */
  function peer({ sendSignal, onMessage }) {
    let pc = null, dc = null, fast = null, gen = 0, timer = null, stopped = !ok;
    const reset = () => {
      clearTimeout(timer);
      for (const c of [dc, fast]) if (c) { c.onopen = c.onclose = c.onerror = c.onmessage = null; try { c.close(); } catch {} }
      if (pc) { pc.onicecandidate = null; try { pc.close(); } catch {} }
      pc = dc = fast = null;
    };
    const retry = (ms = RETRY) => { clearTimeout(timer); if (!stopped) timer = setTimeout(start, ms); };
    async function start() {
      if (stopped) return;
      reset();
      const g = ++gen;
      pc = new RTCPeerConnection({ iceServers: ICE });
      dc = pc.createDataChannel('g', { ordered: true });
      wireChannel(dc, onMessage, () => clearTimeout(timer), () => { if (g === gen) retry(); });
      fast = pc.createDataChannel('p', FAST);
      wireChannel(fast, onMessage, () => {}, () => {});
      pc.onicecandidate = (e) => { if (e.candidate && g === gen) sendSignal({ g, cand: e.candidate.toJSON() }); };
      try {
        await pc.setLocalDescription(await pc.createOffer());
        if (g === gen) sendSignal({ g, sdp: pc.localDescription.toJSON() });
      } catch { retry(); return; }
      timer = setTimeout(() => { if (g === gen && dc?.readyState !== 'open') start(); }, OPEN_TIMEOUT);
    }
    let chain = Promise.resolve();                        // apply setup messages strictly in order
    const handleSignal = (d) => (chain = chain.then(async () => {
      if (!pc || !d || d.g !== gen) return;               // answer to an older attempt
      try {
        if (d.sdp) await pc.setRemoteDescription(d.sdp);
        else if (d.cand) await pc.addIceCandidate(d.cand);
      } catch {}
    }));
    return {
      start: () => { if (!ok) return; stopped = false; if (!dc || dc.readyState !== 'open') start(); },
      stop: () => { stopped = true; reset(); },
      handleSignal,
      send: (msg, quick = false) => (quick && sendOn(fast, msg)) || sendOn(dc, msg),
      get open() { return dc?.readyState === 'open'; },
    };
  }

  /** Big-screen side: answers each phone / viewer (key 'p:<player id>' or 'v:<viewer id>'). */
  function host({ sendSignal, onMessage }) {
    const links = new Map();      // key -> { pc, dc, g, pending: [] }
    function drop(key) {
      const l = links.get(key);
      if (!l) return;
      links.delete(key);
      for (const c of [l.dc, l.fast]) if (c) c.onopen = c.onclose = c.onerror = c.onmessage = null;
      try { l.pc.close(); } catch {}
    }
    let chain = Promise.resolve();                        // apply setup messages strictly in order
    const handleSignal = (key, d) => (chain = chain.then(() => apply(key, d)));
    async function apply(key, d) {
      if (!ok || !d) return;
      if (d.sdp && d.sdp.type === 'offer') {
        drop(key);
        const pc = new RTCPeerConnection({ iceServers: ICE });
        const l = { pc, dc: null, g: d.g };
        links.set(key, l);
        pc.ondatachannel = (e) => {
          if (e.channel.label === 'p') { l.fast = e.channel; wireChannel(l.fast, (m) => onMessage(key, m), () => {}, () => {}); return; }
          l.dc = e.channel;
          wireChannel(l.dc, (m) => onMessage(key, m), () => {}, () => { if (links.get(key) === l) drop(key); });
        };
        pc.onicecandidate = (e) => { if (e.candidate && links.get(key) === l) sendSignal(key, { g: l.g, cand: e.candidate.toJSON() }); };
        try {
          await pc.setRemoteDescription(d.sdp);
          await pc.setLocalDescription(await pc.createAnswer());
          if (links.get(key) === l) sendSignal(key, { g: l.g, sdp: pc.localDescription.toJSON() });
        } catch { drop(key); }
      } else if (d.cand) {
        const l = links.get(key);
        if (l && l.g === d.g) { try { await l.pc.addIceCandidate(d.cand); } catch {} }
      }
    }
    return {
      handleSignal, drop,
      dropAll: () => { for (const key of [...links.keys()]) drop(key); },
      send: (key, msg, quick = false) => (quick && sendOn(links.get(key)?.fast, msg)) || sendOn(links.get(key)?.dc, msg),
      isOpen: (key) => links.get(key)?.dc?.readyState === 'open',
    };
  }

  /** The first RTCPeerConnection of a page sets up the browser's WebRTC machinery, which blocks the page
   *  for about half a second (later ones take a millisecond): pages call this at a moment of their choosing
   *  instead of having it land on the moment a phone joins. */
  function warm() { if (ok) try { new RTCPeerConnection().close(); } catch {} }

  window.RTCLink = { peer, host, warm, supported: ok };
})();
