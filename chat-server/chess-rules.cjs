// กติกาหมากรุก ใช้ร่วมกันระหว่างหน้าเว็บ (โชว์ตาที่เดินได้) กับเซิร์ฟเวอร์ (ตัดสินจริง)
// กระดาน = 64 ช่อง ช่อง 0 = a8 · ตัวใหญ่ = ขาว ตัวเล็ก = ดำ · '.' = ว่าง
(function (root, make) {
  if (typeof module === 'object' && module.exports) module.exports = make();
  else root.CKChess = make();
})(this, function () {
  var KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
  var DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]], LINE = [[1, 0], [-1, 0], [0, 1], [0, -1]], ALL = DIAG.concat(LINE);
  var color = function (p) { return p === '.' ? '' : p === p.toUpperCase() ? 'w' : 'b'; };
  var other = function (c) { return c === 'w' ? 'b' : 'w'; };
  var at = function (x, y) { return x >= 0 && x < 8 && y >= 0 && y < 8 ? y * 8 + x : -1; };

  function fromFEN(fen) {
    var p = fen.split(' '), b = '';
    p[0].replace(/\//g, '').split('').forEach(function (ch) { b += /\d/.test(ch) ? '........'.slice(0, +ch) : ch; });
    var ep = p[3] && p[3] !== '-' ? (8 - +p[3][1]) * 8 + 'abcdefgh'.indexOf(p[3][0]) : -1;
    return { b: b, turn: p[1] || 'w', c: (p[2] || '-').replace('-', ''), ep: ep, half: +p[4] || 0, seen: {} };
  }
  function create() { var s = fromFEN('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'); s.seen[key(s)] = 1; return s; }
  function key(s) { return s.b + s.turn + s.c + s.ep; }

  // ช่อง i ถูกฝ่าย by โจมตีอยู่ไหม
  function attacked(b, i, by) {
    var x = i % 8, y = (i / 8) | 0, up = by === 'w' ? 1 : -1;
    var is = function (j, t) { return j >= 0 && b[j] !== '.' && color(b[j]) === by && b[j].toLowerCase() === t; };
    if (is(at(x - 1, y + up), 'p') || is(at(x + 1, y + up), 'p')) return true;
    for (var k = 0; k < 8; k++) if (is(at(x + KNIGHT[k][0], y + KNIGHT[k][1]), 'n') || is(at(x + ALL[k][0], y + ALL[k][1]), 'k')) return true;
    for (var d = 0; d < 8; d++) {
      var dx = ALL[d][0], dy = ALL[d][1];
      for (var n = 1; ; n++) {
        var j = at(x + dx * n, y + dy * n); if (j < 0) break;
        if (b[j] === '.') continue;
        if (is(j, 'q') || is(j, d < 4 ? 'b' : 'r')) return true;
        break;
      }
    }
    return false;
  }
  function inCheck(s, c) { var k = s.b.indexOf(c === 'w' ? 'K' : 'k'); return k >= 0 && attacked(s.b, k, other(c)); }

  function pseudo(s) {
    var out = [], b = s.b, me = s.turn;
    var add = function (f, t, extra) { var m = { from: f, to: t }; if (extra) for (var k in extra) m[k] = extra[k]; out.push(m); };
    var pawn = function (f, t) { if (t < 8 || t >= 56) ['q', 'r', 'b', 'n'].forEach(function (p) { add(f, t, { promo: p }); }); else add(f, t); };
    for (var i = 0; i < 64; i++) {
      var p = b[i]; if (color(p) !== me) continue;
      var x = i % 8, y = (i / 8) | 0, t = p.toLowerCase();
      if (t === 'p') {
        var dir = me === 'w' ? -1 : 1, one = at(x, y + dir);
        if (one >= 0 && b[one] === '.') {
          pawn(i, one);
          var two = at(x, y + 2 * dir);
          if (y === (me === 'w' ? 6 : 1) && b[two] === '.') add(i, two, { dbl: true });
        }
        [-1, 1].forEach(function (dx) {
          var j = at(x + dx, y + dir); if (j < 0) return;
          if (color(b[j]) === other(me)) pawn(i, j); else if (j === s.ep) add(i, j, { ep: true });
        });
        continue;
      }
      var dirs = t === 'n' ? KNIGHT : t === 'b' ? DIAG : t === 'r' ? LINE : ALL, slide = t === 'b' || t === 'r' || t === 'q';
      dirs.forEach(function (d) {
        for (var n = 1; ; n++) {
          var j = at(x + d[0] * n, y + d[1] * n); if (j < 0 || color(b[j]) === me) break;
          add(i, j);
          if (b[j] !== '.' || !slide) break;
        }
      });
      if (t === 'k') {
        var home = me === 'w' ? 60 : 4, foe = other(me), K = me === 'w' ? 'K' : 'k', Q = me === 'w' ? 'Q' : 'q', R = me === 'w' ? 'R' : 'r';
        if (i === home && !attacked(b, home, foe)) {
          if (s.c.indexOf(K) >= 0 && b[home + 3] === R && b[home + 1] === '.' && b[home + 2] === '.' && !attacked(b, home + 1, foe) && !attacked(b, home + 2, foe)) add(i, home + 2, { castle: 'k' });
          if (s.c.indexOf(Q) >= 0 && b[home - 4] === R && b[home - 1] === '.' && b[home - 2] === '.' && b[home - 3] === '.' && !attacked(b, home - 1, foe) && !attacked(b, home - 2, foe)) add(i, home - 2, { castle: 'q' });
        }
      }
    }
    return out;
  }

  function apply(s, m) {
    var b = s.b.split(''), p = b[m.from], me = s.turn, take = b[m.to] !== '.' || !!m.ep;
    b[m.to] = m.promo ? (me === 'w' ? m.promo.toUpperCase() : m.promo) : p;
    b[m.from] = '.';
    if (m.ep) b[m.to + (me === 'w' ? 8 : -8)] = '.';
    if (m.castle) { var rf = m.castle === 'k' ? m.from + 3 : m.from - 4, rt = m.castle === 'k' ? m.from + 1 : m.from - 1; b[rt] = b[rf]; b[rf] = '.'; }
    var c = s.c;
    [[60, 'KQ'], [4, 'kq'], [63, 'K'], [56, 'Q'], [7, 'k'], [0, 'q']].forEach(function (x) {
      if (m.from === x[0] || m.to === x[0]) x[1].split('').forEach(function (r) { c = c.replace(r, ''); });
    });
    var half = take || p.toLowerCase() === 'p' ? 0 : s.half + 1;
    var n = { b: b.join(''), turn: other(me), c: c, ep: m.dbl ? (m.from + m.to) / 2 : -1, half: half, seen: s.seen };
    return n;
  }

  function legal(s) { return pseudo(s).filter(function (m) { return !inCheck(apply(s, m), s.turn); }); }

  // เดินจริง: คืนสถานะใหม่ หรือ null ถ้าผิดกติกา
  function move(s, from, to, promo) {
    var m = legal(s).filter(function (x) { return x.from === from && x.to === to && (!x.promo || x.promo === (promo || 'q')); })[0];
    if (!m) return null;
    var n = apply(s, m), seen = {};
    if (n.half) for (var k in s.seen) seen[k] = s.seen[k];
    seen[key(n)] = (seen[key(n)] || 0) + 1;
    n.seen = seen;
    return n;
  }

  // null = ยังไม่จบ · res: 'w' | 'b' | 'd'
  function status(s) {
    if (!legal(s).length) return inCheck(s, s.turn) ? { res: other(s.turn), why: 'mate' } : { res: 'd', why: 'stalemate' };
    if (s.half >= 100) return { res: 'd', why: 'fifty' };
    if (s.seen && s.seen[key(s)] >= 3) return { res: 'd', why: 'repeat' };
    var rest = s.b.replace(/[.kK]/g, '');
    if (rest === '' || /^[bnBN]$/.test(rest)) return { res: 'd', why: 'material' };
    return null;
  }

  return { create: create, fromFEN: fromFEN, legal: legal, apply: apply, move: move, status: status, inCheck: inCheck, color: color };
});
