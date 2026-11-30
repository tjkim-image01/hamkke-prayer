/* Rtc: 기도 시간에 방장의 목소리를 교인들에게 바로 들려준다 (WebRTC, 브라우저끼리 직접 연결).
   소리는 서버를 거치지 않는다. 연결을 맺는 데 필요한 짧은 글(신호)만 Store.rtcSend / Store.rtcPoll 로 주고받는다.

   모양: 방장 한 사람이 보내고, 교인은 듣기만 한다. 듣는 사람마다 연결을 하나씩 맺는다.
     교인  "듣겠습니다"(offer) ─────────► 방장
     교인  ◄───────── "보냅니다"(answer)  방장      그 뒤로 소리가 방장 → 교인으로 흐른다

   쓰는 법
     Rtc.canHost() / Rtc.canListen()
     var c = Rtc.host(sessionId, { onState(state, info), onCount(n), onLevel(v), onPreview(stream) }, { video: true|false });
         c.stop(); c.mute(true); c.camera(false)
         state: 'mic' → 'on'(info = { video: 영상도 보내는가, note: 알릴 말 }) → 'off' | 'error'(info = 보여 줄 문장)
         video:true 면 카메라도 켜서 영상까지 보낸다. 카메라를 못 쓰면 음성만 보내고 note 로 알린다. onPreview 는 내 모습을 보여 줄 줄기.
     var c = Rtc.listen(sessionId, { onState(state, info) }, { video: true|false, videoEl: <video> });   c.stop()
         state: 'connecting' → 'live'(info = { video: 영상이 오고 있는가 }) → 'retry' → 'live' … | 'ended' | 'off' | 'error'
         video:true 면 영상도 받아 videoEl 에 튼다. false 면 음성만 받는다 (방장이 영상을 보내고 있어도 음성만 온다).
     Rtc.listen 은 단추를 누른 그 순간에 부르는 것이 가장 확실하다 (브라우저가 소리를 허락하는 조건).

   알아 둘 것
   - 통신망에 따라 직접 연결이 막히는 곳이 있다. 그때는 중계 서버(TURN)가 있어야 하고, 주소를
     config.js 의 APP_CONFIG.iceServers 에 넣으면 여기서 쓴다. 넣지 않으면 공개 STUN 만 쓴다.
   - 방장 기기가 듣는 사람 수만큼 따로 보내므로 음성은 많아야 수십 명까지다.
   - 영상은 훨씬 무겁다. 보는 사람마다 따로 보내므로 방장의 올리는 속도가 (보는 사람 수 × VIDEO_KBPS)만큼 필요하다.
     그래서 화질을 낮게(360p, 초당 15장, 350kbps) 묶어 두었다. 영상으로 보는 사람은 열 명 안쪽을 생각한 구조다. */
(function () {
  'use strict';
  var POLL_HOST = 1500, POLL_LISTEN = 1200, ANSWER_WAIT = 20000, GATHER_WAIT = 2500, MAX_TRIES = 3;
  var VIDEO_KBPS = 350, VIDEO = { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 15, max: 20 } };
  var AUDIO = { echoCancellation: true, noiseSuppression: true, autoGainControl: true };
  var PC = window.RTCPeerConnection || window.webkitRTCPeerConnection || null;
  function noop() {}
  function ice() {
    var c = window.APP_CONFIG || {};
    return Array.isArray(c.iceServers) && c.iceServers.length ? c.iceServers : [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }];
  }
  function canListen() { return !!PC; }
  function canHost() { return !!(PC && navigator.mediaDevices && navigator.mediaDevices.getUserMedia); }
  // 주소 후보를 다 모을 때까지 기다린다. 신호를 몇 초에 한 번씩만 주고받으므로, 후보를 하나씩 보내지 않고 모아서 한 번에 보낸다
  function gathered(pc) {
    return new Promise(function (res) {
      if (pc.iceGatheringState === 'complete') { res(); return; }
      var t = setTimeout(done, GATHER_WAIT);
      function done() { clearTimeout(t); pc.removeEventListener('icegatheringstatechange', chk); res(); }
      function chk() { if (pc.iceGatheringState === 'complete') done(); }
      pc.addEventListener('icegatheringstatechange', chk);
    });
  }
  function micMessage(e) {
    var n = e && e.name;
    if (n === 'NotAllowedError' || n === 'SecurityError') return '마이크를 쓸 수 없습니다. 브라우저에서 이 사이트의 마이크를 허용해 주세요';
    if (n === 'NotFoundError' || n === 'OverconstrainedError') return '마이크를 찾지 못했습니다';
    if (n === 'NotReadableError') return '다른 앱이 마이크를 쓰고 있습니다';
    return (e && e.user !== false && /[가-힣]/.test(e.message || '') && e.message) || '음성을 보내지 못했습니다. 다시 눌러 주세요';
  }
  function closePc(pc) { if (!pc) return; pc.ontrack = pc.onconnectionstatechange = pc.ondatachannel = null; try { pc.close(); } catch (e) {} }

  // ---------- 방장: 마이크를 열고, 듣겠다는 사람마다 연결을 맺어 준다 ----------
  function host(sessionId, cb, opts) {
    cb = cb || {}; opts = opts || {};
    var store = opts.store || window.Store, stream = opts.stream || null, peers = {}, after = 0, timer = 0, dead = false, started = false;
    var actx = null, levelTimer = 0;
    function state(s, info) { try { (cb.onState || noop)(s, info); } catch (e) {} }
    function count() { var n = 0; Object.keys(peers).forEach(function (k) { if (peers[k].pc.connectionState === 'connected') n++; }); try { (cb.onCount || noop)(n); } catch (e) {} }
    function drop(id) { if (!peers[id]) return; closePc(peers[id].pc); delete peers[id]; count(); }
    function answer(m) {
      drop(m.from);
      var pc = new PC({ iceServers: ice() }), me = { pc: pc };
      peers[m.from] = me;
      stream.getAudioTracks().forEach(function (t) { pc.addTrack(t, stream); });
      // 영상은 받겠다고 한 사람에게만 보낸다 (보내 온 신호에 영상 자리가 있을 때)
      var wantsVideo = /(^|\n)m=video /.test(m.data || ''), vSender = null;
      if (wantsVideo) stream.getVideoTracks().forEach(function (t) { vSender = pc.addTrack(t, stream); });
      pc.ondatachannel = function (ev) { me.dc = ev.channel; };   // 듣는 쪽이 연 알림 길. 멈출 때 여기로 바로 알린다
      pc.onconnectionstatechange = function () {
        if (peers[m.from] !== me) return;
        if (pc.connectionState === 'failed' || pc.connectionState === 'closed') drop(m.from); else count();
      };
      pc.setRemoteDescription({ type: 'offer', sdp: m.data })
        .then(function () { return pc.createAnswer(); })
        .then(function (a) { return pc.setLocalDescription(a); })
        .then(function () {
          if (vSender) { try { var ps = vSender.getParameters(); if (!ps.encodings || !ps.encodings.length) ps.encodings = [{}]; ps.encodings[0].maxBitrate = VIDEO_KBPS * 1000; vSender.setParameters(ps).then(noop, noop); } catch (e) {} }
          return gathered(pc);
        })
        .then(function () { if (dead || peers[m.from] !== me) return; return store.rtcSend(sessionId, { to: m.from, type: 'answer', tag: m.tag, data: pc.localDescription.sdp }); })
        .catch(function () { if (peers[m.from] === me) drop(m.from); });
    }
    function loop() {
      if (dead) return;
      store.rtcPoll(sessionId, { as: 'host', after: after }).then(function (r) {
        if (dead) return;
        (r.msgs || []).forEach(function (m) { if (m.seq > after) after = m.seq; if (m.type === 'offer') answer(m); else if (m.type === 'bye') drop(m.from); });
      }, noop).then(function () { if (!dead) timer = setTimeout(loop, POLL_HOST); });
    }
    function meter() {   // 내 목소리가 들어가고 있는지 보여 줄 크기 값
      var C = window.AudioContext || window.webkitAudioContext; if (!C || !cb.onLevel) return;
      try {
        actx = new C(); var an = actx.createAnalyser(), buf; an.fftSize = 512; buf = new Uint8Array(an.fftSize);
        actx.createMediaStreamSource(stream).connect(an);
        levelTimer = setInterval(function () {
          an.getByteTimeDomainData(buf); var s = 0, v, i; for (i = 0; i < buf.length; i++) { v = (buf[i] - 128) / 128; s += v * v; }
          try { cb.onLevel(Math.min(1, Math.sqrt(s / buf.length) * 4)); } catch (e) {}
        }, 120);
      } catch (e) {}
    }
    function shut() {
      clearTimeout(timer); clearInterval(levelTimer);
      // 듣는 사람에게 "끝"을 먼저 보내고, 그 글이 나갈 틈을 준 뒤 연결을 닫는다
      var old = peers; peers = {};
      Object.keys(old).forEach(function (k) { try { if (old[k].dc && old[k].dc.readyState === 'open') old[k].dc.send('bye'); } catch (e) {} });
      setTimeout(function () { Object.keys(old).forEach(function (k) { closePc(old[k].pc); }); }, 250);
      if (stream && !opts.stream) stream.getTracks().forEach(function (t) { try { t.stop(); } catch (e) {} });
      if (actx) { try { actx.close(); } catch (e) {} actx = null; }
    }
    function stop() {
      if (dead) return; dead = true; shut();
      if (started) store.rtcSend(sessionId, { type: 'off' }).then(noop, noop);
      state('off');
    }
    if (!canHost() && !opts.stream) { dead = true; setTimeout(function () { state('error', '이 브라우저에서는 음성을 보낼 수 없습니다'); }, 0); return { stop: noop, mute: noop, camera: noop }; }
    state('mic');
    var note = '';
    function open() {
      if (stream) return Promise.resolve(stream);
      if (!opts.video) return navigator.mediaDevices.getUserMedia({ audio: AUDIO, video: false });
      // 카메라를 못 쓰면(없거나 막았거나 다른 앱이 쓰는 중) 음성만이라도 보낸다
      return navigator.mediaDevices.getUserMedia({ audio: AUDIO, video: VIDEO }).catch(function () {
        return navigator.mediaDevices.getUserMedia({ audio: AUDIO, video: false }).then(function (s) { note = '카메라를 쓸 수 없어 음성만 보냅니다'; return s; });
      });
    }
    open()
      .then(function (s) { stream = s; if (dead) { shut(); return null; } return store.rtcSend(sessionId, { type: 'on', video: s.getVideoTracks().length > 0 }); })
      .then(function (r) {
        if (dead || r === null) return;
        var hasVideo = stream.getVideoTracks().length > 0;
        started = true; state('on', { video: hasVideo, note: note }); count(); meter(); loop();
        if (hasVideo && cb.onPreview) { try { cb.onPreview(stream); } catch (e) {} }
      })
      .catch(function (e) { if (dead) return; dead = true; shut(); state('error', micMessage(e)); });
    return {
      stop: stop,
      mute: function (on) { if (stream) stream.getAudioTracks().forEach(function (t) { t.enabled = !on; }); },
      camera: function (on) { if (stream) stream.getVideoTracks().forEach(function (t) { t.enabled = !!on; }); }   // 잠깐 가릴 때
    };
  }

  // ---------- 교인: 방장에게 "듣겠습니다"를 보내고, 답이 오면 소리를 튼다 ----------
  function listen(sessionId, cb, opts) {
    cb = cb || {}; opts = opts || {};
    var store = opts.store || window.Store, pc = null, dead = false, tries = 0, timer = 0, lostTimer = 0, after = 0, tag = '';
    var out = null, audio = null, vout = null, videoEl = opts.video ? (opts.videoEl || null) : null;
    function state(s, info) { try { (cb.onState || noop)(s, info); } catch (e) {} }
    // 누른 순간에 소리 낼 자리를 먼저 틀어 둔다. 소리 줄기는 연결된 뒤에 여기에 꽂는다
    try {
      out = new MediaStream(); audio = opts.audio || new Audio();
      audio.autoplay = true; audio.playsInline = true; audio.setAttribute('playsinline', ''); audio.srcObject = out;
      var p = audio.play(); if (p && p.catch) p.catch(noop);
      if (opts.video) { vout = new MediaStream(); if (videoEl) { videoEl.muted = true; videoEl.playsInline = true; videoEl.setAttribute('playsinline', ''); videoEl.autoplay = true; videoEl.srcObject = vout; } }
    } catch (e) {}
    function clear() {
      clearTimeout(timer); clearTimeout(lostTimer); closePc(pc); pc = null;
      if (out) out.getTracks().forEach(function (t) { out.removeTrack(t); });
      if (vout) vout.getTracks().forEach(function (t) { vout.removeTrack(t); });
    }
    function end(s, info) {
      if (dead) return; dead = true;
      if (s === 'off') store.rtcSend(sessionId, { to: 'host', type: 'bye' }).then(noop, noop);
      clear(); if (audio) { try { audio.pause(); audio.srcObject = null; } catch (e) {} }
      if (videoEl) { try { videoEl.pause(); videoEl.srcObject = null; } catch (e) {} }
      state(s, info);
    }
    function retry() {
      if (dead) return;
      clear();
      if (++tries >= MAX_TRIES) { end('error', '방장의 음성에 닿지 못했습니다. 통신망이 직접 연결을 막고 있을 수 있습니다'); return; }
      state('retry'); timer = setTimeout(connect, 800);
    }
    function connect() {
      if (dead) return;
      var mine = pc = new PC({ iceServers: ice() }), since = Date.now();
      tag = Math.random().toString(36).slice(2, 10);
      var myTag = tag;
      try { pc.addTransceiver('audio', { direction: 'recvonly' }); } catch (e) {}
      if (opts.video) { try { pc.addTransceiver('video', { direction: 'recvonly' }); } catch (e) {} }
      // 알림 길: 방장이 멈추면 서버를 거치지 않고 여기로 바로 알려 온다
      try { var dc = pc.createDataChannel('ctl'); dc.onmessage = function (ev) { if (pc === mine && ev.data === 'bye') end('ended'); }; } catch (e) {}
      pc.ontrack = function (ev) {
        if (pc !== mine || !out) return;
        if (ev.track.kind === 'video') { if (vout) { vout.addTrack(ev.track); if (videoEl) { var v = videoEl.play(); if (v && v.catch) v.catch(noop); } } return; }
        out.addTrack(ev.track); var q = audio.play(); if (q && q.catch) q.catch(noop);
      };
      // 영상이 실제로 오고 있는가: 방장이 영상을 보내지 않으면 영상 자리가 닫힌 채로 맺어진다
      function gotVideo() { try { return mine.getTransceivers().some(function (t) { return t.receiver && t.receiver.track && t.receiver.track.kind === 'video' && /recv/.test(t.currentDirection || ''); }); } catch (e) { return false; } }
      pc.onconnectionstatechange = function () {
        if (pc !== mine || dead) return;
        var cs = mine.connectionState;
        if (cs === 'connected') { clearTimeout(lostTimer); tries = 0; state('live', { video: !!opts.video && gotVideo() }); }
        else if (cs === 'failed') retry();
        else if (cs === 'disconnected') { clearTimeout(lostTimer); lostTimer = setTimeout(function () { if (pc === mine && mine.connectionState !== 'connected') retry(); }, 5000); }
      };
      mine.createOffer({ offerToReceiveAudio: true })
        .then(function (o) { return mine.setLocalDescription(o); })
        .then(function () { return gathered(mine); })
        .then(function () { if (dead || pc !== mine) return null; return store.rtcSend(sessionId, { to: 'host', type: 'offer', tag: myTag, data: mine.localDescription.sdp }); })
        .then(function (r) { if (r === null || dead || pc !== mine) return; wait(); })
        .catch(function (e) {
          if (dead || pc !== mine) return;
          // 방장이 이미 멈췄으면 서버가 한국어 문장으로 거절한다. 그때는 다시 시도하지 않는다
          if (e && e.code === 'voice-off') end('ended'); else retry();
        });
      function wait() {
        if (dead || pc !== mine) return;
        store.rtcPoll(sessionId, { after: after }).then(function (r) {
          if (dead || pc !== mine) return;
          var got = null;
          (r.msgs || []).forEach(function (m) { if (m.seq > after) after = m.seq; if (m.type === 'answer' && m.tag === myTag) got = m; });
          if (got) { mine.setRemoteDescription({ type: 'answer', sdp: got.data }).catch(function () { if (pc === mine) retry(); }); return; }
          if (r.voiceOn === false) { end('ended'); return; }
          if (Date.now() - since > ANSWER_WAIT) { retry(); return; }
          timer = setTimeout(wait, POLL_LISTEN);
        }, function () { if (dead || pc !== mine) return; if (Date.now() - since > ANSWER_WAIT) retry(); else timer = setTimeout(wait, POLL_LISTEN * 2); });
      }
    }
    if (!canListen()) { dead = true; setTimeout(function () { state('error', '이 브라우저에서는 방장 음성을 들을 수 없습니다'); }, 0); return { stop: noop, ended: noop }; }
    state('connecting'); connect();
    return {
      stop: function () { end('off'); },
      // 화면이 getLive 로 voiceOn 이 꺼진 것을 보면 이것을 불러 알려 준다
      ended: function () { end('ended'); }
    };
  }

  window.Rtc = { canHost: canHost, canListen: canListen, host: host, listen: listen };
})();
