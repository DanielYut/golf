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
  const sendOn = (dc, msg) => {
    if (!dc || dc.readyState !== 'open') return false;
    try { dc.send(JSON.stringify(msg)); return true; } catch { return false; }
  };

  /** Phone or viewer side: makes the offer, retries while the screen is reachable. */
  function peer({ sendSignal, onMessage }) {
    let pc = null, dc = null, gen = 0, timer = null, stopped = !ok;
    const reset = () => {
      clearTimeout(timer);
      if (dc) { dc.onopen = dc.onclose = dc.onerror = dc.onmessage = null; try { dc.close(); } catch {} }
      if (pc) { pc.onicecandidate = null; try { pc.close(); } catch {} }
      pc = dc = null;
    };
    const retry = (ms = RETRY) => { clearTimeout(timer); if (!stopped) timer = setTimeout(start, ms); };
    async function start() {
      if (stopped) return;
      reset();
      const g = ++gen;
      pc = new RTCPeerConnection({ iceServers: ICE });
      dc = pc.createDataChannel('g', { ordered: true });
      wireChannel(dc, onMessage, () => clearTimeout(timer), () => { if (g === gen) retry(); });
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
      send: (msg) => sendOn(dc, msg),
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
      if (l.dc) l.dc.onopen = l.dc.onclose = l.dc.onerror = l.dc.onmessage = null;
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
      send: (key, msg) => sendOn(links.get(key)?.dc, msg),
      isOpen: (key) => links.get(key)?.dc?.readyState === 'open',
    };
  }

  window.RTCLink = { peer, host, supported: ok };
})();
