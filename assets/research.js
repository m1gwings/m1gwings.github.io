// Research tabs with one animated setting per topic, and the gentle reveal of sections on scroll.
{
  const NS = 'http://www.w3.org/2000/svg';
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const STOP = Symbol('stop');

  const el = (tag, attrs = {}, parent, text) => {
    const node = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
    if (text !== undefined) node.textContent = text;
    if (parent) parent.append(node);
    return node;
  };
  const node = (parent, x, y, label, r = 16) => {
    const g = el('g', {class: 'node'}, parent);
    g.style.transform = `translate(${x}px,${y}px)`;
    el('circle', {r}, g);
    el('text', {}, g, label);
    return g;
  };
  const place = (g, x, y, instant) => {
    if (instant) { g.style.transition = 'none'; g.getBBox(); }
    g.style.transform = `translate(${x}px,${y}px)`;
    if (instant) { g.getBoundingClientRect(); g.style.transition = ''; }
  };

  class Anim {
    constructor(svg) {
      this.svg = svg;
      this.cap = svg.parentElement.querySelector('.cap');
      this.build();
    }
    caption(n, text) {
      const cap = this.cap;
      cap.classList.add('fade');
      clearTimeout(this.capTimer);
      this.capTimer = setTimeout(() => {
        cap.replaceChildren();
        const badge = document.createElement('span');
        badge.className = 'n';
        badge.textContent = n;
        cap.append(badge, text);
        cap.classList.remove('fade');
      }, still ? 0 : 200);
    }
    async wait(ms, tok) {
      await new Promise(r => setTimeout(r, ms));
      if (tok.dead) throw STOP;
    }
    start() {
      this.stop();
      const tok = this.tok = {dead: false};
      this.reset();
      if (still) { this.still(); return; }
      this.run(tok).catch(e => { if (e !== STOP) console.error(e); });
    }
    stop() {
      if (this.tok) this.tok.dead = true;
      cancelAnimationFrame(this.frame);
    }
  }

  // 1. Combinatorial bandits with ranking feedback: pick a set, observe its ranking, update the estimates.
  class Ranking extends Anim {
    build() {
      const s = this.svg;
      this.X = i => 34 + i * 50.3;
      this.u = [0.30, 0.85, 0.40, 0.20, 0.95, 0.35, 0.75, 0.25];
      this.rounds = [[[0, 3, 6], [6, 0, 3]], [[1, 5, 7], [1, 5, 7]], [[2, 4, 6], [4, 6, 2]], [[1, 4, 6], [4, 1, 6]]];
      this.slots = [200, 262, 324];
      el('text', {x: 14, y: 14}, s, 'arms');
      el('line', {class: 'axis', x1: 14, x2: 406, y1: 132, y2: 132}, s);
      el('text', {x: 14, y: 150}, s, 'estimates');
      this.bars = this.u.map((_, i) => el('rect', {class: 'bar', x: this.X(i) - 7, y: 82, width: 14, height: 50, rx: 3}, s));
      this.arms = this.u.map((_, i) => node(s, this.X(i), 46, i + 1));
      el('text', {x: 14, y: 210}, s, 'observed');
      el('text', {x: 14, y: 226}, s, 'ranking');
      this.slots.forEach((x, k) => {
        el('circle', {class: 'slot', cx: x, cy: 208, r: 17}, s);
        el('text', {x, y: 244, 'text-anchor': 'middle'}, s, ['1st', '2nd', '3rd'][k]);
      });
      this.tokens = [0, 1, 2].map(() => { const g = node(s, 0, 0, ''); g.classList.add('mv', 'sel'); g.style.opacity = 0; return g; });
    }
    reset() {
      this.est = this.u.map(() => 0.06);
      this.seen = this.u.map(() => 0);
      this.bars.forEach(b => { b.style.transform = 'scaleY(0.06)'; });
      this.arms.forEach(a => a.classList.remove('sel', 'best'));
      this.tokens.forEach(t => { t.style.opacity = 0; });
    }
    show(chosen, ranking, instant) {
      ranking.forEach((arm, k) => {
        const t = this.tokens[k];
        t.querySelector('text').textContent = arm + 1;
        place(t, this.X(arm), 46, true);
        t.style.opacity = 1;
        setTimeout(() => place(t, this.slots[k], 208, instant), instant ? 0 : 60 + k * 140);
      });
    }
    learn(chosen) {
      chosen.forEach(i => {
        this.seen[i]++;
        this.est[i] = this.u[i] * (this.seen[i] > 1 ? 1 : 0.85);
        this.bars[i].style.transform = `scaleY(${this.est[i]})`;
      });
    }
    async run(tok) {
      for (;;) {
        for (const [chosen, ranking] of this.rounds) {
          this.caption(1, 'pick a set of arms');
          chosen.forEach(i => this.arms[i].classList.add('sel'));
          await this.wait(1100, tok);
          this.caption(2, 'observe how they are ranked');
          this.show(chosen, ranking);
          await this.wait(1500, tok);
          this.caption(3, 'update the estimates');
          this.learn(chosen);
          await this.wait(1200, tok);
          this.tokens.forEach(t => { t.style.opacity = 0; });
          this.arms.forEach(a => a.classList.remove('sel'));
          await this.wait(350, tok);
        }
        this.caption('✓', 'best set found: 2, 5, 7');
        [1, 4, 6].forEach(i => this.arms[i].classList.add('best'));
        await this.wait(2800, tok);
        this.reset();
        await this.wait(700, tok);
      }
    }
    still() {
      this.rounds.forEach(([chosen]) => this.learn(chosen));
      this.learn([1, 4, 6]);
      [1, 4, 6].forEach(i => this.arms[i].classList.add('best'));
      this.show([1, 4, 6], [4, 1, 6], true);
      this.caption('✓', 'pick a set, observe its ranking, update: the best set is 2, 5, 7');
    }
  }

  // 2. Learning to rank from incomplete rankings: short partial rankings arrive, the global ranking reorders.
  class Aggregate extends Anim {
    build() {
      const s = this.svg;
      this.items = 'ABCDEF';
      this.Y = r => 44 + r * 38;
      this.obs = [['AD', 'ADFBEC'], ['BFE', 'ADBFEC'], ['CF', 'ADBCFE'], ['BD', 'ABDCFE'], ['CDE', 'ABCDFE'], ['EF', 'ABCDEF']];
      el('text', {x: 14, y: 14}, s, 'observed');
      el('text', {x: 406, y: 14, 'text-anchor': 'end'}, s, 'global ranking');
      el('line', {class: 'axis', x1: 262, x2: 262, y1: 26, y2: 238}, s);
      for (let r = 0; r < 6; r++) el('text', {x: 330, y: this.Y(r) + 4, 'text-anchor': 'end'}, s, r + 1);
      this.nodes = Object.fromEntries([...this.items].map(c => { const g = node(s, 372, 0, c); g.classList.add('mv'); return [c, g]; }));
      this.rows = el('g', {}, s);
    }
    order(seq, instant) {
      [...seq].forEach((c, r) => place(this.nodes[c], 372, this.Y(r), instant));
    }
    reset() {
      this.order('DAFBEC', true);
      this.rows.replaceChildren();
      Object.values(this.nodes).forEach(n => n.classList.remove('sel', 'best'));
    }
    add(pair, instant) {
      const rows = [...this.rows.children];
      rows.forEach((g, k) => {
        const y = 58 + (k + 1) * 52;
        g.style.transform = `translate(0px,${y}px)`;
        if (k >= 3) { g.style.opacity = 0; setTimeout(() => g.remove(), 400); }
      });
      const g = el('g', {class: 'mv'});
      this.rows.prepend(g);
      [...pair].forEach((c, j) => {
        const n = node(g, 30 + j * 64, 0, c, 14);
        n.classList.add('sel');
        if (j) el('text', {class: 'sep', x: 30 + j * 64 - 32, y: 0}, g, '›');
      });
      place(g, 0, 44, true);
      g.style.opacity = 0;
      g.getBoundingClientRect();
      g.style.opacity = 1;
      place(g, 0, 58, instant);
    }
    async run(tok) {
      for (;;) {
        for (const [pair, after] of this.obs) {
          this.caption(1, 'observe a few items ranked');
          this.add(pair);
          [...pair].forEach(c => this.nodes[c].classList.add('sel'));
          await this.wait(1300, tok);
          this.caption(2, 'aggregate into a global ranking');
          this.order(after);
          await this.wait(1300, tok);
          Object.values(this.nodes).forEach(n => n.classList.remove('sel'));
        }
        this.caption('✓', 'true ranking recovered: A, B, C, D, E, F');
        Object.values(this.nodes).forEach(n => n.classList.add('best'));
        await this.wait(2800, tok);
        [...this.rows.children].forEach(g => { g.style.opacity = 0; });
        Object.values(this.nodes).forEach(n => n.classList.remove('best'));
        await this.wait(450, tok);
        this.reset();
        await this.wait(500, tok);
      }
    }
    still() {
      this.obs.slice(-4).forEach(([pair]) => this.add(pair, true));
      this.order('ABCDEF', true);
      this.caption('✓', 'partial rankings aggregate into the true ranking A, B, C, D, E, F');
    }
  }

  // 3. Restless rising bandits: every reward curve rises over time, pulled or not; the best arm changes.
  class Rising extends Anim {
    build() {
      const s = this.svg;
      this.px = t => 44 + t * 340;
      this.py = v => 222 - v * 196;
      this.mu = [t => 0.45 + 0.20 * (1 - Math.exp(-t / 0.15)), t => 0.22 + 0.34 * (1 - Math.exp(-t / 0.45)), t => 0.08 + 0.92 * (1 - Math.exp(-t / 0.7))];
      el('line', {class: 'axis', x1: 44, x2: 392, y1: 222, y2: 222}, s);
      el('line', {class: 'axis', x1: 44, x2: 44, y1: 14, y2: 222}, s);
      el('text', {x: 392, y: 242, 'text-anchor': 'end'}, s, 'time');
      el('text', {x: 52, y: 14}, s, 'expected reward');
      this.curves = this.mu.map(() => el('path', {class: 'curve'}, s));
      this.labels = this.mu.map((_, i) => el('text', {}, s, 'ABC'[i]));
      this.dots = el('g', {}, s);
      this.R = 14;
    }
    reset() {
      this.dots.replaceChildren();
      this.draw(0);
    }
    best(t) {
      const v = this.mu.map(f => f(t));
      return v.indexOf(Math.max(...v));
    }
    draw(t) {
      this.mu.forEach((f, i) => {
        let d = '';
        for (let k = 0; k <= 60; k++) {
          const x = t * k / 60;
          d += `${k ? 'L' : 'M'}${this.px(x).toFixed(1)},${this.py(f(x)).toFixed(1)}`;
        }
        this.curves[i].setAttribute('d', d);
      });
      // Labels at the curve heads, nudged apart so they never overlap.
      const ys = this.mu.map((f, i) => [this.py(f(t)) + 4, i]).sort((a, b) => a[0] - b[0]);
      for (let k = 1; k < ys.length; k++) ys[k][0] = Math.max(ys[k][0], ys[k - 1][0] + 13);
      ys.forEach(([y, i]) => { this.labels[i].setAttribute('x', this.px(t) + 8); this.labels[i].setAttribute('y', y); });
      const lead = this.best(t);
      this.curves.forEach((c, i) => c.classList.toggle('lead', i === lead));
    }
    pick(k) {
      const t = (k + 0.5) / this.R;
      const arm = k % 3 === 2 ? (this.best(t) + 1 + (k % 2)) % 3 : this.best(t);
      el('circle', {class: 'pick', cx: this.px(t), cy: this.py(this.mu[arm](t)), r: 4.5}, this.dots);
    }
    async run(tok) {
      for (;;) {
        const T = 8000;
        let done = 0;
        await new Promise((resolve, reject) => {
          const t0 = performance.now();
          const tick = now => {
            if (tok.dead) return reject(STOP);
            const t = Math.min(1, (now - t0) / T);
            this.draw(t);
            while (done < this.R && (done + 0.5) / this.R <= t) this.pick(done++);
            this.caption(...(t < 0.34 ? [1, 'rewards rise over time, pulled or not'] : t < 0.62 ? [2, 'each round, the learner pulls one arm'] : [3, 'the best arm changes: C overtakes A']));
            if (t < 1) this.frame = requestAnimationFrame(tick); else resolve();
          };
          this.frame = requestAnimationFrame(tick);
        });
        await this.wait(2600, tok);
        this.reset();
        await this.wait(500, tok);
      }
    }
    caption(n, text) {
      if (n === this.lastN) return;
      this.lastN = n;
      super.caption(n, text);
    }
    still() {
      this.draw(1);
      for (let k = 0; k < this.R; k++) this.pick(k);
      this.caption('✓', 'rewards rise over time, pulled or not; C overtakes A');
    }
  }

  // Tabs: the selected topic is shown and animated while the research block is on screen.
  const block = document.querySelector('.rs');
  if (block) {
    const tabs = [...block.querySelectorAll('[role=tab]')];
    const anims = {cmab: Ranking, ltr: Aggregate, rise: Rising};
    const live = {};
    let visible = false, current = tabs.find(t => t.getAttribute('aria-selected') === 'true');
    const key = tab => tab.id.slice(4);
    const play = () => {
      Object.values(live).forEach(a => a.stop());
      if (!visible) return;
      const k = key(current);
      live[k] ??= new anims[k](document.getElementById(`anim-${k}`));
      live[k].lastN = undefined;
      live[k].start();
    };
    const select = tab => {
      if (tab === current) return;
      current = tab;
      tabs.forEach(t => {
        const on = t === tab;
        t.setAttribute('aria-selected', on);
        t.tabIndex = on ? 0 : -1;
        const panel = document.getElementById(`panel-${key(t)}`);
        panel.hidden = !on;
        if (on) { panel.classList.remove('enter'); panel.getBoundingClientRect(); panel.classList.add('enter'); }
      });
      play();
    };
    tabs.forEach((t, i) => {
      t.addEventListener('click', () => select(t));
      t.addEventListener('keydown', e => {
        const step = {ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1}[e.key];
        if (!step) return;
        e.preventDefault();
        const next = tabs[(i + step + tabs.length) % tabs.length];
        next.focus();
        select(next);
      });
    });
    if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver(([entry]) => {
        if (entry.isIntersecting !== visible) { visible = entry.isIntersecting; play(); }
      }, {threshold: 0.2});
      io.observe(block);
    } else { visible = true; play(); }
  }

  // Reveal: sections fade up as they enter the screen; without the observer or with reduced motion, all stays visible.
  if (!still && 'IntersectionObserver' in window) {
    const items = [...document.querySelectorAll('.rv')];
    const io = new IntersectionObserver(entries => {
      entries.forEach(e => { if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); } });
    }, {rootMargin: '0px 0px -6% 0px'});
    items.forEach(n => {
      const r = n.getBoundingClientRect();
      if (r.top < innerHeight) n.classList.add('in'); else io.observe(n);
    });
    document.documentElement.classList.add('reveal');
  }
}
