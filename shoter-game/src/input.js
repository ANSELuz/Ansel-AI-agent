// Boshqaruv: klaviatura + sichqoncha (kompyuter) va sensorli ekran (Android).
// Har kadrda snapshot() chaqiriladi; "bir martalik" tugmalar shu yerda tozalanadi.

const JOY_RADIUS = 62; // CSS piksel

export class Input {
  constructor() {
    this.keys = new Set();
    this.held = { fire: false, aim: false, sprint: false, tab: false };
    this.touchAimToggle = false;
    this.joy = { x: 0, y: 0 };
    this.look = { x: 0, y: 0 };
    this.edges = { jump: false, reload: false, weapon: 0, slot: 0, firePress: false, pause: false };
    this.handlers = {};
  }

  on(name, fn) {
    this.handlers[name] = fn;
  }

  emit(name, ...args) {
    if (this.handlers[name]) this.handlers[name](...args);
  }

  bindKeyboardMouse(canvas) {
    const codeMap = {
      KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
      KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
    };
    window.addEventListener('keydown', (e) => {
      this.keys.add(e.code);
      if (e.code === 'Space') { this.edges.jump = true; e.preventDefault(); }
      else if (e.code === 'KeyR' && !e.repeat) this.edges.reload = true;
      else if (e.code === 'KeyQ' && !e.repeat) this.edges.weapon += 1;
      else if (e.code === 'Escape' && !e.repeat) this.edges.pause = true;
      else if (e.code === 'Tab') { this.held.tab = true; e.preventDefault(); }
      else if (/^Digit[1-6]$/.test(e.code) && !e.repeat) this.edges.slot = parseInt(e.code.slice(5), 10);
      if (codeMap[e.code] && e.code.startsWith('Arrow')) e.preventDefault();
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
      if (e.code === 'Tab') this.held.tab = false;
    });
    window.addEventListener('blur', () => this.releaseAll());

    canvas.addEventListener('mousedown', (e) => {
      if (e.button === 0) {
        this.held.fire = true;
        this.edges.firePress = true;
        this.emit('lock');
      } else if (e.button === 2) {
        this.held.aim = true;
      }
    });
    window.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.held.fire = false;
      if (e.button === 2) this.held.aim = false;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement) {
        this.look.x += e.movementX;
        this.look.y += e.movementY;
      }
    });
  }

  bindTouch(root) {
    const joy = root.querySelector('#joy');
    const base = root.querySelector('#joyBase');
    const knob = root.querySelector('#knob');
    const look = root.querySelector('#look');
    let joyId = null;
    let cx = 0;
    let cy = 0;
    const setKnob = (dx, dy) => {
      knob.style.transform = `translate(${dx}px, ${dy}px)`;
    };

    // Dinamik joystick: barmog'i qo'ygan joyda halqa paydo bo'ladi
    joy.addEventListener('pointerdown', (e) => {
      joyId = e.pointerId;
      joy.setPointerCapture(e.pointerId);
      cx = e.clientX;
      cy = e.clientY;
      base.style.left = cx + 'px';
      base.style.top = cy + 'px';
      base.classList.add('show');
      setKnob(0, 0);
      e.preventDefault();
    });
    joy.addEventListener('pointermove', (e) => {
      if (e.pointerId !== joyId) return;
      let dx = e.clientX - cx;
      let dy = e.clientY - cy;
      const len = Math.hypot(dx, dy);
      if (len > JOY_RADIUS) {
        dx = (dx / len) * JOY_RADIUS;
        dy = (dy / len) * JOY_RADIUS;
      }
      this.joy.x = dx / JOY_RADIUS;
      this.joy.y = -dy / JOY_RADIUS;
      setKnob(dx, dy);
    });
    const joyEnd = (e) => {
      if (e.pointerId !== joyId) return;
      joyId = null;
      this.joy.x = 0;
      this.joy.y = 0;
      base.classList.remove('show');
      setKnob(0, 0);
    };
    joy.addEventListener('pointerup', joyEnd);
    joy.addEventListener('pointercancel', joyEnd);

    let lookId = null;
    let lx = 0;
    let ly = 0;
    look.addEventListener('pointerdown', (e) => {
      lookId = e.pointerId;
      look.setPointerCapture(e.pointerId);
      lx = e.clientX;
      ly = e.clientY;
      e.preventDefault();
    });
    look.addEventListener('pointermove', (e) => {
      if (e.pointerId !== lookId) return;
      this.look.x += (e.clientX - lx) * 1.6;
      this.look.y += (e.clientY - ly) * 1.6;
      lx = e.clientX;
      ly = e.clientY;
    });
    const lookEnd = (e) => {
      if (e.pointerId === lookId) lookId = null;
    };
    look.addEventListener('pointerup', lookEnd);
    look.addEventListener('pointercancel', lookEnd);

    root.querySelectorAll('[data-btn]').forEach((btn) => {
      const name = btn.dataset.btn;
      const down = (e) => {
        e.preventDefault();
        e.stopPropagation();
        btn.classList.add('on');
        if (name === 'fire') { this.held.fire = true; this.edges.firePress = true; }
        else if (name === 'aim') this.touchAimToggle = !this.touchAimToggle;
        else if (name === 'jump') this.edges.jump = true;
        else if (name === 'reload') this.edges.reload = true;
        else if (name === 'weapon') this.edges.weapon += 1;
        else if (name === 'pause') this.edges.pause = true;
      };
      const up = (e) => {
        e.preventDefault();
        btn.classList.remove('on');
        if (name === 'fire') this.held.fire = false;
      };
      btn.addEventListener('pointerdown', down);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('pointerleave', up);
    });
  }

  releaseAll() {
    this.held.fire = false;
    this.held.aim = false;
    this.held.tab = false;
    this.keys.clear();
  }

  // Har kadrda bir marta: holat + bir martalik hodisalar
  snapshot(lookScale) {
    const k = this.keys;
    let fx = (k.has('KeyD') || k.has('ArrowRight') ? 1 : 0) - (k.has('KeyA') || k.has('ArrowLeft') ? 1 : 0);
    let fy = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    if (Math.abs(this.joy.x) > 0.05 || Math.abs(this.joy.y) > 0.05) {
      fx = this.joy.x;
      fy = this.joy.y;
    }
    const mag = Math.hypot(fx, fy);
    const joyFull = mag > 0.92 && Math.abs(this.joy.y) > 0.7;

    const s = {
      fx,
      fy,
      lookX: this.look.x * lookScale,
      lookY: this.look.y * lookScale,
      fire: this.held.fire,
      firePress: this.edges.firePress,
      aim: this.held.aim || this.touchAimToggle,
      sprint: k.has('ShiftLeft') || k.has('ShiftRight') || joyFull,
      jump: this.edges.jump,
      reload: this.edges.reload,
      weaponStep: this.edges.weapon,
      slot: this.edges.slot,
      pause: this.edges.pause,
      tab: this.held.tab,
    };
    this.look.x = 0;
    this.look.y = 0;
    this.edges.jump = false;
    this.edges.reload = false;
    this.edges.weapon = 0;
    this.edges.slot = 0;
    this.edges.firePress = false;
    this.edges.pause = false;
    return s;
  }
}
