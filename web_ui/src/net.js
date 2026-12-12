// 联机网络层：取票 → WS 建连 → auth.login → 请求/响应配对 → 心跳 RTT 延迟测量
//
// 延迟口径：每 2s 发一帧 {cmd:'ping', req_id}，服务端在 WS 帧解析后立刻回 {cmd:'pong'}，
// 不经过业务与 Redis，RTT ≈ 客户端到服务的网络往返 + 一次进程内处理（亚毫秒级）。

const QS = new URLSearchParams(location.search);

function apiBase() {
  if (QS.get('api')) return QS.get('api');
  return location.protocol.startsWith('http') ? location.origin : 'http://localhost:9501';
}

function wsUrl() {
  if (QS.get('ws')) return QS.get('ws');
  const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
  // WS 与 HTTP 同端口同源（serve 进程按路径 /ws 分流），换域名/反代不用改代码
  return proto + location.host + '/ws';
}

export { apiBase, wsUrl };

export class Net {
  constructor() {
    this.handlers = new Map();       // cmd -> [fn]
    this.pending = new Map();        // req_id -> {resolve, reject, timer}
    this.reqSeq = 0;
    this.pingSeq = 0;
    this.ws = null;
    this.connected = false;
    this.rtt = { last: 0, ema: 0, max: 0 };
    this.onRtt = null;               // (rtt) => void
    this.onDisconnect = null;
    this.onReconnected = null;       // () => void，自动重连成功后回调（调用方自己去 ddz.sync）
    this.stopped = false;            // stop() 之后不再自动重连
    this.reconnectTimer = null;
    this.reconnectAttempt = 0;
    // uid 必须「每标签页一份」：同一个浏览器开多个标签页做三人测试时，
    // localStorage 是共享的，三个标签会拿到同一个 uid → 服务端 locate(uid) 认成同一个人，
    // 只会给他一个座位，另外两个标签永远收不到 ddz.turn，表现就是「其他玩家出不来牌」。
    // 所以这里用 sessionStorage（每标签页独立、刷新仍保留），不再从 localStorage 继承。
    this.uid = sessionStorage.getItem('ddz3d_uid')
      || ('u' + Math.random().toString(36).slice(2, 10));
    sessionStorage.setItem('ddz3d_uid', this.uid);
  }

  on(cmd, fn) {
    if (!this.handlers.has(cmd)) this.handlers.set(cmd, []);
    this.handlers.get(cmd).push(fn);
    return this;
  }

  emit(cmd, data) {
    const list = this.handlers.get(cmd);
    if (!list) return;
    for (const fn of list) {
      try { fn(data); } catch (e) { console.error(`[net] handler ${cmd} failed`, e); }
    }
  }

  /** 取票 + 建连 + 登录。成功后开始延迟心跳。 */
  async connect() {
    this.stopped = false;
    const res = await fetch(`${apiBase()}/api/socket/ticket`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uid: this.uid }),
    });
    if (!res.ok) throw new Error(`取票失败（HTTP ${res.status}）`);
    const body = await res.json();
    const ticket = body?.data?.ticket ?? body?.ticket;
    await this.openWs(ticket);
    this.reconnectAttempt = 0;
    this.startPing();
  }

  openWs(ticket) {
    return new Promise((resolve, reject) => {
      let settled = false;
      const ws = new WebSocket(wsUrl());
      this.ws = ws;

      const fail = (msg) => {
        if (settled) return;
        settled = true;
        reject(new Error(msg));
      };
      const timer = setTimeout(() => fail('连接服务超时'), 6000);

      ws.onopen = () => {
        this.sendRaw({ cmd: 'auth.login', req_id: `a${++this.reqSeq}`, data: { ticket } });
      };
      ws.onmessage = (ev) => this.onFrame(String(ev.data), () => {
        if (!settled) { settled = true; clearTimeout(timer); resolve(); }
      });
      ws.onerror = () => fail('服务连接失败');
      ws.onclose = () => {
        clearTimeout(timer);
        if (ws !== this.ws) return;   // 旧连接的回调，忽略
        this.connected = false;
        if (!settled) { fail('服务连接已断开'); return; }
        this.onDisconnect?.();
        this.scheduleReconnect();
      };
    });
  }

  /**
   * 断线自动重连：1s、2s、3s…最多 5s 一次，直到连上或调用 stop()。
   * 重连成功后由 onReconnected 回调负责 ddz.sync 恢复房间视图。
   */
  scheduleReconnect() {
    if (this.stopped || this.reconnectTimer) return;
    const delay = Math.min(5000, 1000 + this.reconnectAttempt * 1000);
    this.reconnectAttempt++;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.stopped) return;
      this.connect().then(
        () => this.onReconnected?.(),
        () => this.scheduleReconnect(),
      );
    }, delay);
  }

  sendRaw(obj) {
    if (this.ws && this.ws.readyState === 1) this.ws.send(JSON.stringify(obj));
  }

  onFrame(raw, onAuthed) {
    let frame;
    try { frame = JSON.parse(raw); } catch { return; }
    if (!frame || typeof frame.cmd !== 'string') return;

    if (frame.cmd === 'pong') {
      const t0 = this.pingSentAt?.get(frame.req_id);
      if (t0 != null) {
        this.pingSentAt.delete(frame.req_id);
        this.recordRtt(performance.now() - t0);
      }
      return;
    }
    if (frame.cmd === 'error' && frame.req_id && this.pending.has(frame.req_id)) {
      this.settle(frame.req_id, frame);
      return;
    }
    if (frame.cmd === 'auth.login') {
      if (frame.code === 0) {
        this.connected = true;
        onAuthed();
      }
      return;
    }

    // 请求的 ack（cmd 同名 + req_id 配对）
    if (frame.req_id && this.pending.has(frame.req_id)) {
      this.settle(frame.req_id, frame);
      return;
    }
    // 服务端广播
    if (frame.code === 0) this.emit(frame.cmd, frame.data ?? {});
  }

  settle(reqId, frame) {
    const p = this.pending.get(reqId);
    if (!p) return;
    this.pending.delete(reqId);
    clearTimeout(p.timer);
    if (frame.code === 0) p.resolve(frame.data ?? {});
    else p.reject({ code: frame.code, msg: frame.msg || '操作失败' });
  }

  /** 业务请求：解析 data；失败 reject {code, msg} */
  request(cmd, data = {}, timeoutMs = 6000) {
    if (!this.connected) return Promise.reject({ code: -1, msg: '连接已断开，正在重连…' });
    const reqId = `r${++this.reqSeq}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(reqId);
        reject({ code: -1, msg: '请求超时' });
      }, timeoutMs);
      this.pending.set(reqId, { resolve, reject, timer });
      this.sendRaw({ cmd, req_id: reqId, data });
    });
  }

  /* ---------------- 延迟测量 ---------------- */

  startPing() {
    clearInterval(this.pingTimer);
    this.pingSentAt = new Map();
    this.pingTimer = setInterval(() => this.pingOnce(), 2000);
    this.pingOnce();
  }

  pingOnce() {
    if (!this.ws || this.ws.readyState !== 1) return;
    const id = `p${++this.pingSeq}`;
    this.pingSentAt.set(id, performance.now());
    this.sendRaw({ cmd: 'ping', req_id: id });
    // 6s 没回 pong 视为丢包，rtt 记 -1
    setTimeout(() => {
      if (this.pingSentAt.has(id)) {
        this.pingSentAt.delete(id);
        this.rtt.last = -1;
        this.onRtt?.(this.rtt);
      }
    }, 6000);
  }

  recordRtt(ms) {
    this.rtt.last = Math.round(ms);
    this.rtt.max = Math.max(this.rtt.max, this.rtt.last);
    this.rtt.ema = this.rtt.ema ? this.rtt.ema * 0.7 + this.rtt.last * 0.3 : this.rtt.last;
    this.onRtt?.(this.rtt);
  }

  stop() {
    this.stopped = true;
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = null;
    clearInterval(this.pingTimer);
    this.pingTimer = null;
    this.ws?.close();
    this.ws = null;
    this.connected = false;
  }
}
