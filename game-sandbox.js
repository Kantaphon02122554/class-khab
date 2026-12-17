// กรงรันเกมของ ClassKhab — ใช้ร่วมกันใน games.html และชุดทดสอบ
// · iframe sandbox="allow-scripts" อย่างเดียว (ไม่มี allow-same-origin) → เกมได้ origin ว่าง แตะ localStorage/คุกกี้/หน้าแม่ไม่ได้
// · ไม่ให้ allow-popups / allow-forms / allow-top-navigation / allow-modals
// · CSP ในหัวเอกสาร: ปิดการโหลด/ส่งข้อมูลออกเน็ตทั้งหมด (fetch, รูป, ฟอนต์, สคริปต์ภายนอก)
// · ถ้าเกมพาตัวเองไปหน้าอื่น (โหลดครั้งที่ 2) → ปิดเกมทิ้ง แต่ปิดได้หลังคำขอออกไปแล้ว: สิ่งที่พิมพ์ในเกมยังรั่วทาง URL ได้
//   (ไม่มีโทเค็น/ข้อมูลล็อกอินให้รั่ว) ด่านกันจริงของเรื่องนี้คือ AI เขียนโค้ดเอง + gamescan + ตรวจเนื้อหาก่อนเผยแพร่ + ปุ่มรายงาน
// · ช่องทางที่คุยกับแอปได้: CK.score(n) และ CK.net (เล่นหลายคน) ส่งออกได้แค่ตัวเลข ส่วนที่เข้าไปมีแค่ตัวเลขกับชื่อเล่นในห้อง (ไม่ส่งโทเค็น/เลขประจำตัว)
(function (g) {
  var CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src data:; media-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-src 'none'; worker-src 'none'; manifest-src 'none'";
  // สคริปต์แรกในกรง (ก่อนโค้ดเกม):
  // 1) ลบ WebRTC — CSP ไม่ครอบคลุม STUN/TURN ส่งข้อมูลออกเงียบๆ ได้
  // 1.5) ปิด contentWindow/contentDocument ของกรอบย่อย + ลบกรอบที่เกมแทรกเข้ามา
  // 2) ดักการเปลี่ยนหน้าด้วย Navigation API (ชั้นสำรองของ frame-src 'none' ในหน้าแม่)
  // 3) CK.score ช่องทางเดียวที่ส่งตัวเลขออกมา
  var BRIDGE = '<script>(function(){var w=window,p=w.parent;' +
    '["RTCPeerConnection","webkitRTCPeerConnection","RTCDataChannel","RTCSessionDescription","RTCIceCandidate","RTCRtpSender","RTCRtpReceiver","RTCRtpTransceiver","RTCCertificate"].forEach(function(k){' +
    'try{delete w[k]}catch(e){}try{Object.defineProperty(w,k,{value:undefined,writable:false,configurable:false})}catch(e){}});' +
    // กรอบย่อยในเกมได้ window ใหม่ที่ยังมี WebRTC → ปิดทางเข้าถึง และลบกรอบที่ถูกแทรกทิ้ง
    '["contentWindow","contentDocument"].forEach(function(k){try{Object.defineProperty(HTMLIFrameElement.prototype,k,{get:function(){return null},configurable:false})}catch(e){}});' +
    'try{["getSVGDocument"].forEach(function(k){Object.defineProperty(HTMLIFrameElement.prototype,k,{value:function(){return null},configurable:false})})}catch(e){}' +
    'try{new MutationObserver(function(ms){ms.forEach(function(m){m.addedNodes.forEach(function(n){if(n.nodeType===1){if(/^(IFRAME|FRAME|OBJECT|EMBED)$/.test(n.tagName))n.remove();else if(n.querySelectorAll)n.querySelectorAll("iframe,frame,object,embed").forEach(function(x){x.remove()})}})})}).observe(document.documentElement,{childList:true,subtree:true})}catch(e){}' +
    'try{if(w.navigation)w.navigation.addEventListener("navigate",function(e){try{e.preventDefault()}catch(x){}})}catch(e){}' +
    // CK.net: ส่งได้เฉพาะอาร์เรย์ตัวเลข 1–8 ตัว · send = สถานะล่าสุด (ส่งจริงไม่เกิน 10 ครั้ง/วินาที) · emit = เหตุการณ์
    'var h={},last=null,timer=0,at=0,cnt=0;function nums(a){return Array.isArray(a)&&a.length>0&&a.length<9&&a.every(function(x){return typeof x==="number"&&isFinite(x)})?a.slice():null}' +
    'w.addEventListener("message",function(e){if(e.source!==p)return;var d=e.data||{},f=h[d.ckNet];if(f)f(d.a)});' +
    'function flush(){timer=0;if(last){p.postMessage({ck:"net",k:"s",v:last},"*");last=null;timer=setTimeout(flush,100)}}' +
    'var net=Object.freeze({max:function(){},on:function(n,f){if(typeof f!=="function")return;h[n]=f;if(n==="start")p.postMessage({ck:"netready"},"*")},' +
    'send:function(a){var v=nums(a);if(!v)return;last=v;if(!timer)flush()},emit:function(a){var v=nums(a),t=Date.now();if(t-at>1000){at=t;cnt=0}if(v&&++cnt<=10)p.postMessage({ck:"net",k:"e",v:v},"*")}});' +
    'Object.defineProperty(w,"CK",{value:Object.freeze({net:net,score:function(n){n=Number(n);if(isFinite(n))p.postMessage({ck:"score",v:Math.max(-1e9,Math.min(1e9,Math.floor(n)))},"*")}}),writable:false,configurable:false})})();<\/script>';

  function buildDoc(code, extra) {
    var body = String(code || '').replace(/^\s*<!doctype[^>]*>/i, '');
    return '<!DOCTYPE html><html><head><meta charset="utf-8">' +
      '<meta http-equiv="Content-Security-Policy" content="' + CSP + '">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">' +
      '<style>html,body{margin:0;height:100%;overflow:hidden;background:#000;touch-action:none}</style>' +
      BRIDGE + (extra || '') + body;   // extra = สคริปต์ของเราเองเท่านั้น (เช่น CKMap ของเกมในแผนที่)
  }

  // วางเกมลงใน host (element) คืนฟังก์ชันหยุดเกม · opts.onScore(n), opts.onKilled(reason)
  function mount(host, code, opts) {
    opts = opts || {};
    host.innerHTML = '';
    var f = document.createElement('iframe');
    f.setAttribute('sandbox', 'allow-scripts');
    f.setAttribute('referrerpolicy', 'no-referrer');
    f.setAttribute('allow', "camera 'none'; microphone 'none'; geolocation 'none'; payment 'none'; usb 'none'; serial 'none'; bluetooth 'none'; clipboard-read 'none'; clipboard-write 'none'; display-capture 'none'");
    f.setAttribute('title', 'เกม');
    f.style.cssText = 'width:100%;height:100%;border:0;display:block;background:#000';
    var loads = 0, dead = false;
    function kill(reason) {
      if (dead) return; dead = true;
      window.removeEventListener('message', onMsg);
      try { f.remove(); } catch (e) {}
      if (opts.onKilled) opts.onKilled(reason);
    }
    function onMsg(e) {
      if (dead || e.source !== f.contentWindow) return;
      var d = e.data;
      if (opts.onMessage) opts.onMessage(d, function (m) { if (!dead && f.contentWindow) f.contentWindow.postMessage(m, '*'); });
      if (d && d.ck === 'score' && typeof d.v === 'number' && opts.onScore) opts.onScore(d.v);
    }
    f.addEventListener('load', function () { loads++; if (loads > 1) kill('navigate'); });
    window.addEventListener('message', onMsg);
    f.srcdoc = buildDoc(code, opts.extra);
    host.appendChild(f);
    return function stop() { kill('stop'); };
  }

  g.CKSandbox = { mount: mount, buildDoc: buildDoc, CSP: CSP };
})(window);
