// 联机大厅：建房 / 房间码加入 / 座位与准备 / 开局 / 延迟角标
import { Net } from './net.js';

const AVATARS = ['🀄', '🌿', '🎋'];

export class Lobby {
  constructor(net, hooks = {}) {
    this.net = net;
    this.hooks = hooks;
    this.room = null;
    this.buildDom();
    this.bindNet();
  }

  /* ---------------- DOM ---------------- */

  buildDom() {
    // 延迟角标（全局常显）
    const badge = document.createElement('div');
    badge.id = 'net-latency';
    badge.className = 'net-latency idle';
    badge.textContent = '延迟 --';
    document.body.appendChild(badge);
    this.badge = badge;

    // 大厅遮罩
    const root = document.createElement('div');
    root.id = 'lobby';
    root.className = 'overlay';
    root.innerHTML = `
      <div class="lobby-card">
        <p class="result-kicker">ONLINE MATCH</p>
        <h2 class="lobby-title">联机对战<span>3 人</span></h2>

        <div class="lobby-connect" id="lobby-connect">
          <label class="lobby-label">你的昵称</label>
          <input class="lobby-input" id="lobby-name" maxlength="12" placeholder="玩家甲" />
          <div class="lobby-btns">
            <button class="btn primary" id="lobby-join">进 入</button>
          </div>
          <p class="lobby-status" id="lobby-status">输入昵称后进入，可建房或输房间码加入</p>
        </div>

        <div class="lobby-list" id="lobby-list" style="display:none">
          <div class="ll-head">
            <span class="ll-title">在线牌局 <b id="ll-count">0</b></span>
            <button class="btn ghost small" id="lobby-refresh">刷新</button>
          </div>
          <div class="ll-rooms" id="ll-rooms"></div>
          <div class="ll-code-row">
            <input class="lobby-input code" id="ll-code" maxlength="6" placeholder="房码" />
            <button class="btn ghost small" id="ll-code-join">加入</button>
          </div>
          <div class="lobby-btns">
            <button class="btn primary" id="lobby-new">新建一局</button>
          </div>
          <p class="lobby-status" id="ll-status">满 3 人自动开局</p>
        </div>

        <div class="lobby-room" id="lobby-room" style="display:none">
          <div class="lobby-code-row">
            <span class="lobby-code" id="lobby-code">------</span>
            <button class="btn ghost small" id="lobby-copy">复制房码</button>
          </div>
          <div class="lobby-seats" id="lobby-seats"></div>
          <div class="lobby-btns">
            <button class="btn ghost" id="lobby-leave">离开房间</button>
            <button class="btn ghost" id="lobby-ready">准 备</button>
            <button class="btn primary" id="lobby-start">开 局</button>
          </div>
          <p class="lobby-status" id="lobby-room-status"></p>
        </div>
      </div>
    `;
    document.body.appendChild(root);
    this.root = root;

    const $ = (id) => root.querySelector('#' + id);
    this.el = {
      connect: $('lobby-connect'),
      list: $('lobby-list'),
      rooms: $('ll-rooms'),
      count: $('ll-count'),
      listStatus: $('ll-status'),
      codeInput: $('ll-code'),
      room: $('lobby-room'),
      name: $('lobby-name'),
      status: $('lobby-status'),
      code: $('lobby-code'),
      seats: $('lobby-seats'),
      roomStatus: $('lobby-room-status'),
    };

    const savedName = localStorage.getItem('ddz3d_name') || '';
    this.el.name.value = savedName;

    $('lobby-join').addEventListener('click', () => this.enter());
    $('lobby-new').addEventListener('click', () => this.createRoom());
    $('lobby-refresh').addEventListener('click', () => this.refreshRooms());
    $('ll-code-join').addEventListener('click', () => this.joinRoom(this.el.codeInput.value));
    this.el.codeInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.joinRoom(e.target.value); });
    $('lobby-leave').addEventListener('click', () => this.leave());
    $('lobby-ready').addEventListener('click', () => this.toggleReady());
    $('lobby-start').addEventListener('click', () => this.requestStart());
    $('lobby-copy').addEventListener('click', () => {
      navigator.clipboard?.writeText(this.el.code.textContent).then(
        () => this.setStatus('房间码已复制'),
        () => {},
      );
    });
    this.el.name.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.enter(); });
  }

  /* ---------------- 网络事件 ---------------- */

  bindNet() {
    this.net.on('ddz.room.update', (data) => {
      this.room = data.room;
      this.renderRoom();
    });
    this.net.on('ddz.room.closed', (data) => {
      this.room = null;
      this.showLobby();
      this.hooks.onRoomClosed?.(data.reason || '房间已解散');
    });
    this.net.on('ddz.settle', () => {
      // 结算后停留牌桌，等三人点「再来一局」；给一个退出房间的入口
      this.showBackButton();
    });
    this.net.onRtt = (rtt) => this.renderLatency(rtt);
    this.net.onDisconnect = () => {
      this.room = null;
      this.stopPolling();
      this.show();
      this.hooks.onDisconnect?.();
    };
    // 自动重连成功：同一 uid 重新登录后用 ddz.sync 把房间/牌局视图接回来
    this.net.onReconnected = async () => {
      this.hooks.onInfo?.('已重新连接');
      try {
        const sync = await this.net.request('ddz.sync');
        if (sync.room) {
          this.room = sync.room;
          if (sync.room.phase !== 'waiting') this.hooks.onGameStart?.(sync);
          else { this.renderRoom(); this.showRoom(); }
        } else {
          this.showLobby();
          this.startPolling();
        }
      } catch { /* ddz.sync 失败就留在当前界面，等下一次广播 */ }
    };
  }

  /* ---------------- 动作 ---------------- */

  async enter() {
    const name = this.el.name.value.trim() || '玩家甲';
    this.name = name;
    localStorage.setItem('ddz3d_name', name);
    this.hooks.onEntering?.();
    try {
      await this.net.connect();
      this.hooks.onConnected?.(name);
      // 进来先给大厅列表（不自动跳回上一局）：只有真正断线重连（onReconnected）才自动回桌，
      // 否则「点联机对战」会一头扎进上局，看着像界面卡在上一次的状态里。
      let sync = { room: null };
      try { sync = await this.net.request('ddz.sync'); } catch { /* 没有就算了 */ }
      if (sync.room) {
        this.room = sync.room;
        this.showLobby();
        this.hooks.onInfo?.(sync.room.phase === 'waiting'
          ? `你在房间 ${sync.room.code} 里，点它回房间`
          : `你在房间 ${sync.room.code} 还有一局没打完，点「继续」回到牌桌`);
      } else {
        this.showLobby();
      }
    } catch (e) {
      this.hooks.onError?.(e?.message || String(e));
    }
  }

  async createRoom() {
    try {
      await this.ensureConnected();
      const data = await this.net.request('ddz.room.create', { name: this.name ?? localStorage.getItem('ddz3d_name') ?? '' });
      if (data.room) { this.room = data.room; this.renderRoom(); }
    } catch (e) {
      this.setStatus(e.msg || '建房失败');
      this.setListStatus(e.msg || '建房失败');
    }
  }

  async joinRoom(code) {
    const c = String(code || '').trim();
    if (!c) return;
    try {
      await this.ensureConnected();
      const data = await this.net.request('ddz.room.join', { code: c, name: this.name ?? localStorage.getItem('ddz3d_name') ?? '' });
      if (data.room) { this.room = data.room; this.renderRoom(); }
    } catch (e) {
      this.setStatus(e.msg || '加入失败');
      this.setListStatus(e.msg || '加入失败');
      this.refreshRooms();
    }
  }

  /** 点「继续」：回到自己还在里面的进行中对局，用 ddz.sync 把牌桌整套恢复出来 */
  async resumeRoom(code) {
    const c = String(code || '').trim();
    if (!c) return;
    try {
      await this.ensureConnected();
      await this.net.request('ddz.room.join', { code: c, name: this.name ?? localStorage.getItem('ddz3d_name') ?? '' });
      const sync = await this.net.request('ddz.sync');
      if (sync.room) {
        this.room = sync.room;
        this.hooks.onGameStart?.(sync);
      } else {
        this.setListStatus('这局已经不在了');
        this.refreshRooms();
      }
    } catch (e) {
      this.setListStatus(e.msg || '回到牌桌失败');
      this.refreshRooms();
    }
  }

  async leave() {
    try { await this.net.request('ddz.room.leave'); } catch { /* 已断线 */ }
    this.room = null;
    this.showLobby();
    this.hooks.onLeft?.();
  }

  /* ---------------- 大厅列表 ---------------- */

  startPolling() {
    this.stopPolling();
    this.refreshRooms();
    this.pollTimer = setInterval(() => this.refreshRooms(), 2500);
  }

  stopPolling() {
    if (this.pollTimer) { clearInterval(this.pollTimer); this.pollTimer = null; }
  }

  async refreshRooms() {
    if (!this.net.connected) return;
    try {
      const data = await this.net.request('ddz.rooms', {}, 5000);
      this.renderRooms(data.rooms || []);
    } catch { /* 轮询失败静默，下一轮再试 */ }
  }

  renderRooms(rooms) {
    const el = this.el.rooms;
    if (!el) return;
    this.el.count.textContent = rooms.length;
    el.innerHTML = '';
    if (!rooms.length) {
      el.innerHTML = '<p class="ll-empty">当前没有在线牌局，点「新建一局」开始</p>';
      return;
    }
    for (const r of rooms) {
      // mine = 这间房里还留着我的座位：进行中的房也能点进去「继续」
      const mine = !!r.mine;
      const resumable = mine && r.phase !== 'waiting';
      const clickable = !!r.joinable || resumable || (mine && r.phase === 'waiting');
      const btn = document.createElement('button');
      btn.className = 'll-room' + (clickable ? '' : ' locked');
      btn.type = 'button';
      const dots = (r.seats || []).map((s) => {
        const filled = !!s.name;
        return `<i class="ll-dot${filled ? ' on' : ''}" title="${filled ? escapeHtml(s.name) : '空位'}">${filled ? escapeHtml(s.name.slice(0, 1)) : ''}</i>`;
      }).join('');
      const tag = r.phase === 'waiting'
        ? (mine ? '回房' : (r.joinable ? '加入' : '已满'))
        : (resumable ? '继续' : '进行中');
      btn.innerHTML = `
        <span class="ll-code">${escapeHtml(r.code)}</span>
        <span class="ll-mid">
          <span class="ll-dots">${dots}</span>
          <span class="ll-num">${r.occupied}/${r.capacity} 人</span>
        </span>
        <span class="ll-tag ${clickable ? 'join' : 'wait'}">${tag}</span>
      `;
      if (clickable) {
        btn.addEventListener('click', () => {
          if (r.phase === 'waiting') this.joinRoom(r.code);
          else this.resumeRoom(r.code);
        });
      } else {
        btn.disabled = true;
      }
      el.appendChild(btn);
    }
  }

  async toggleReady() {
    const me = this.room?.seats?.find((s) => s.uid === this.net.uid);
    const next = !(me?.ready);
    try {
      const data = await this.net.request('ddz.room.ready', { ready: next });
      if (data.room) { this.room = data.room; this.renderRoom(); }
    } catch (e) { this.setStatus(e.msg || '操作失败'); }
  }

  async requestStart() {
    try { await this.net.request('ddz.game.start'); }
    catch (e) { this.setStatus(e.msg || '开局失败'); }
  }

  /** 结算后的「再来一局」：自己置为准备，三人齐了服务端自动开下一局 */
  async readyAgain() {
    try {
      const data = await this.net.request('ddz.room.ready', { ready: true });
      if (data.room) { this.room = data.room; this.renderRoom(); }
      this.hooks.onInfo?.('已准备，等另外两位也点「再来一局」');
    } catch (e) {
      this.hooks.onError?.(e.msg || '准备失败');
    }
  }

  /* ---------------- 渲染 ---------------- */

  show() { this.root.classList.add('show'); }
  hide() { this.stopPolling(); this.root.classList.remove('show'); }
  /** 首页点「联机对战」：没连过就先给昵称面板，连上过才直接进牌局列表 */
  showRoomPicker() {
    if (this.net.connected) { this.showLobby(); return; }
    this.el.list.style.display = 'none';
    this.el.room.style.display = 'none';
    this.el.connect.style.display = '';
    this.show();
    this.el.name.focus();
  }

  /** 建房/加入前兜底：万一还没连上，先取票建连再发命令 */
  async ensureConnected() {
    if (this.net.connected) return;
    if (!this.name) {
      this.name = this.el.name.value.trim() || localStorage.getItem('ddz3d_name') || '玩家甲';
      localStorage.setItem('ddz3d_name', this.name);
    }
    await this.net.connect();
    this.hooks.onConnected?.(this.name);
  }

  showLobby() {
    this.hideBackButton();
    this.el.connect.style.display = 'none';
    this.el.room.style.display = 'none';
    this.el.list.style.display = '';
    this.show();
    this.startPolling();
  }

  showBackButton() {
    if (!this.backBtn) {
      const b = document.createElement('button');
      b.className = 'btn ghost small lobby-back';
      b.type = 'button';
      b.textContent = '退出房间';
      b.addEventListener('click', () => this.leave());
      document.body.appendChild(b);
      this.backBtn = b;
    }
    this.backBtn.style.display = 'inline-block';
  }

  hideBackButton() {
    if (this.backBtn) this.backBtn.style.display = 'none';
  }

  showRoom() {
    this.el.connect.style.display = 'none';
    this.el.list.style.display = 'none';
    this.el.room.style.display = '';
    this.stopPolling();
    this.renderRoom();
    if (this.room?.phase === 'waiting') this.show();
  }

  setStatus(text) { this.el.status.innerHTML = ''; this.el.status.textContent = text; }
  setListStatus(text) { this.el.listStatus.textContent = text || ''; }
  setRoomStatus(text) { this.el.roomStatus.textContent = text || ''; }

  renderRoom() {
    const room = this.room;
    if (!room) return;
    // 直接切到房间面板（不要再调 showRoom()，否则互相递归）
    this.el.connect.style.display = 'none';
    this.el.list.style.display = 'none';
    this.el.room.style.display = '';
    this.stopPolling();
    this.el.code.textContent = room.code;
    // 只有等待中的房间显示大厅面板；开局后由 main.js 的 ddz.game.start 关闭
    if (room.phase === 'waiting') this.show();
    else this.hide();

    const seatsEl = this.el.seats;
    seatsEl.innerHTML = '';
    for (const s of room.seats) {
      const div = document.createElement('div');
      div.className = 'lobby-seat' + (s.uid ? ' filled' : '') + (s.uid === this.net.uid ? ' me' : '');
      div.innerHTML = `
        <span class="ls-avatar">${s.uid ? (s.avatar || AVATARS[s.seat]) : '＋'}</span>
        <span class="ls-name">${s.uid ? escapeHtml(s.name) + (s.uid === room.owner ? ' <i class="ls-owner">房主</i>' : '') : '等待加入'}</span>
        <span class="ls-state">${s.uid ? (s.ready ? '<b class="ok">已准备</b>' : '未准备') : ''}</span>
      `;
      seatsEl.appendChild(div);
    }

    const me = room.seats.find((s) => s.uid === this.net.uid);
    const readyBtn = this.root.querySelector('#lobby-ready');
    readyBtn.textContent = me?.ready ? '取消准备' : (room.phase === 'over' ? '再来一局' : '准 备');
    readyBtn.disabled = room.phase === 'bidding' || room.phase === 'playing';
    readyBtn.style.display = room.phase === 'waiting' ? 'none' : '';
    // 满 3 人自动开局，不再需要房主点「开局」
    this.root.querySelector('#lobby-start').style.display = 'none';

    const occupied = room.seats.filter((s) => s.uid).length;
    if (room.phase === 'waiting') {
      this.setRoomStatus(`等待玩家加入（${occupied}/3），人满自动开局`);
    } else if (room.phase === 'over') {
      this.setRoomStatus('本局结束，三人各点一次「再来一局」即开下一局');
    } else {
      this.setRoomStatus('');
    }
  }

  renderLatency(rtt) {
    const v = rtt.ema ? Math.round(rtt.ema) : rtt.last;
    if (!rtt.last || rtt.last < 0) {
      this.badge.textContent = '延迟 --';
      this.badge.className = 'net-latency bad';
      return;
    }
    this.badge.textContent = `延迟 ${v}ms`;
    const cls = v < 80 ? 'good' : v < 200 ? 'mid' : 'bad';
    this.badge.className = `net-latency ${cls}`;
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}
