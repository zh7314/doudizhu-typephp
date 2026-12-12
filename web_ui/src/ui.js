// HTML 覆盖层控制
const $ = (id) => document.getElementById(id);

// 角色小图标（随 role 颜色着色）
const ICON_CROWN = '<svg class="role-ico" viewBox="0 0 16 16" aria-hidden="true">'
  + '<path fill="currentColor" d="M1.6 10.8 3 3.2l3.2 3.6L8 2.8l1.8 4L13 3.2l1.4 7.6z"/>'
  + '<rect x="1.6" y="11.9" width="12.8" height="2.2" rx="1.1" fill="currentColor"/>'
  + '</svg>';

const ICON_HAT = '<svg class="role-ico" viewBox="0 0 16 16" aria-hidden="true">'
  + '<path fill="currentColor" d="M8 2.6c-2 0-3.5 1.9-3.5 4.2h7C11.5 4.5 10 2.6 8 2.6z"/>'
  + '<path fill="currentColor" d="M5 5.9h6v1.1H5z" opacity=".55"/>'
  + '<rect x="1.2" y="7" width="13.6" height="2.4" rx="1.2" fill="currentColor"/>'
  + '</svg>';

export class UI {
  constructor(handlers) {
    this.h = handlers;
    this.bubbleTimers = new Map();
    this.toastTimer = null;

    $('btn-play').addEventListener('click', () => this.h.onPlay?.());
    $('btn-pass').addEventListener('click', () => this.h.onPass?.());
    $('btn-hint').addEventListener('click', () => this.h.onHint?.());
    $('btn-bid').addEventListener('click', () => this.h.onBid?.(true));
    $('btn-nobid').addEventListener('click', () => this.h.onBid?.(false));
    $('btn-start').addEventListener('click', () => this.h.onStart?.());
    $('btn-again').addEventListener('click', () => this.h.onAgain?.());
    $('btn-restart').addEventListener('click', () => this.h.onRestart?.());
    $('btn-rules').addEventListener('click', () => this.toggleRules(true));
    $('btn-rules-close').addEventListener('click', () => this.toggleRules(false));
    $('btn-sound').addEventListener('click', () => {
      const on = this.h.onToggleSound?.();
      this.setSound(on);
    });

    // 点击遮罩关闭规则
    $('rules').addEventListener('click', (e) => {
      if (e.target.id === 'rules') this.toggleRules(false);
    });
  }

  setStats({ base, multiplier, score }) {
    if (base != null) $('stat-base').textContent = base;
    if (multiplier != null) $('stat-multi').textContent = `×${multiplier}`;
    if (score != null) $('stat-score').textContent = score > 0 ? `+${score}` : `${score}`;
  }

  setSeat(seat, { name, count, role, active }) {
    if (seat === 0) {
      if (name) $('my-name').textContent = name;
      if (count != null) $('my-count').textContent = count;
      if (role !== undefined) {
        const el = $('my-role');
        el.innerHTML = this.roleText(role, true);
        el.className = `role ${role || ''}`;
      }
      $('me-panel').classList.toggle('active', !!active);
    } else {
      if (name) $(`name-${seat}`).textContent = name;
      if (count != null) $(`count-${seat}`).textContent = count;
      if (role !== undefined) {
        const el = $(`role-${seat}`);
        el.innerHTML = this.roleText(role, true);
        el.className = `role ${role || ''}`;
      }
      $(`seat-${seat}`).classList.toggle('active', !!active);
    }
  }

  /** 地主 = 皇冠图标，农民 = 斗笠图标 */
  roleText(role, withIcon = false) {
    if (!withIcon) {
      if (role === 'landlord') return '地主';
      if (role === 'farmer') return '农民';
      return '待定';
    }
    if (role === 'landlord') return `${ICON_CROWN}地主`;
    if (role === 'farmer') return `${ICON_HAT}农民`;
    return '待定';
  }

  setTurn(seat) {
    for (let i = 0; i < 3; i++) {
      const el = i === 0 ? $('me-panel') : $(`seat-${i}`);
      el.classList.toggle('active', i === seat);
    }
  }

  clearTurn() {
    for (const el of [$('me-panel'), $('seat-1'), $('seat-2')]) el.classList.remove('active');
  }

  /**
   * 回合倒计时：显示在当前行动者面板右上角。
   * 圆环进度用 CSS 变量 --p（1 → 0），秒数用剩下的整数秒。
   */
  setCountdown(sec, total = 20) {
    for (let i = 0; i < 3; i++) {
      const chip = $(`cd-${i}`);
      if (!chip) continue;
      const panel = i === 0 ? $('me-panel') : $(`seat-${i}`);
      const on = panel.classList.contains('active');
      chip.classList.toggle('show', on);
      if (!on) continue;
      const p = Math.max(0, Math.min(1, sec / total));
      chip.style.setProperty('--p', p.toFixed(3));
      chip.classList.toggle('warn', sec <= 5);
      const b = chip.querySelector('b');
      if (b && b.textContent !== String(sec)) b.textContent = sec;
    }
  }

  hideCountdown() {
    for (let i = 0; i < 3; i++) $(`cd-${i}`)?.classList.remove('show');
  }

  showActions(visible, { canPass = false, canHint = true, canPlay = true } = {}) {
    $('action-bar').classList.toggle('show', visible);
    $('btn-pass').disabled = !canPass;
    $('btn-pass').style.display = canPass ? '' : 'none';
    $('btn-hint').disabled = !canHint;
    $('btn-play').disabled = !canPlay;
  }

  showBid(visible) {
    $('bid-bar').classList.toggle('show', visible);
  }

  setTip(text) {
    $('tip').textContent = text || '';
  }

  bubble(seat, text, tone = '') {
    const el = $(`bubble-${seat}`);
    if (!el) return;
    el.textContent = text;
    el.className = `bubble show ${tone}`;
    clearTimeout(this.bubbleTimers.get(seat));
    this.bubbleTimers.set(seat, setTimeout(() => {
      el.classList.remove('show');
    }, 1600));
  }

  toast(text, tone = '') {
    const el = $('toast');
    el.textContent = text;
    el.className = `toast show ${tone}`;
    clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
  }

  flash(kind = 'bomb') {
    const el = $('flash');
    el.className = `flash ${kind}`;
    void el.offsetWidth;
    el.classList.add('go');
    setTimeout(() => { el.className = 'flash'; }, 620);
  }

  setSound(on) {
    $('btn-sound').classList.toggle('off', !on);
    $('btn-sound').textContent = on ? '♪' : '♪';
  }

  showStart(visible) {
    $('start').classList.toggle('show', visible);
  }

  toggleRules(show) {
    $('rules').classList.toggle('show', show);
  }

  showResult({ win, delta, multiplier, rows }) {
    const root = $('result');
    $('result-title').textContent = win ? '胜 利' : '惜 败';
    $('result-title').className = `result-title ${win ? 'win' : 'lose'}`;
    $('result-sub').textContent = win
      ? '牌局收官，这一桌归你。'
      : '差一点，再来一局就能翻盘。';
    $('result-delta').textContent = `${delta > 0 ? '+' : ''}${delta}`;
    $('result-delta').className = `result-delta ${delta >= 0 ? 'win' : 'lose'}`;
    $('result-multi').textContent = `倍数 ×${multiplier}`;

    const list = $('result-rows');
    list.innerHTML = '';
    for (const r of rows) {
      const row = document.createElement('div');
      row.className = `result-row ${r.me ? 'me' : ''}`;
      row.innerHTML = `
        <span class="ra">${r.avatar}</span>
        <span class="rn">${r.name}<i class="role ${r.role}">${this.roleText(r.role, true)}</i></span>
        <span class="rc">${r.cards} 张</span>
        <span class="rd ${r.delta >= 0 ? 'up' : 'down'}">${r.delta > 0 ? '+' : ''}${r.delta}</span>
      `;
      list.appendChild(row);
    }

    // 撒花
    const confetti = $('confetti');
    confetti.innerHTML = '';
    if (win) {
      const colors = ['#f0d9a4', '#e6b95f', '#b5344a', '#5fc7a5', '#f6ead2'];
      for (let i = 0; i < 46; i++) {
        const p = document.createElement('i');
        p.style.left = `${Math.random() * 100}%`;
        p.style.background = colors[i % colors.length];
        p.style.animationDelay = `${Math.random() * 1.2}s`;
        p.style.animationDuration = `${1.8 + Math.random() * 1.6}s`;
        p.style.transform = `rotate(${Math.random() * 360}deg)`;
        confetti.appendChild(p);
      }
    }

    root.classList.add('show');
  }

  hideResult() {
    $('result').classList.remove('show');
  }
}

