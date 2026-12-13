/**
 * Ambient theme particles, locomotive smoke puffs, and arrival confetti stars.
 */

export class EffectsSystem {
  constructor() {
    this.ambient = [];
    this.smoke = [];
    this.confetti = [];
    this.lastThemeId = null;
    this.width = 1200;
    this.height = 800;
  }

  resize(width, height) {
    this.width = Math.max(300, width);
    this.height = Math.max(300, height);
  }

  setTheme(theme) {
    if (!theme || this.lastThemeId === theme.id) return;
    this.lastThemeId = theme.id;
    this.ambient = [];
    const count = 24;
    for (let i = 0; i < count; i += 1) {
      this.ambient.push(this._makeAmbientParticle(theme.particleType, true));
    }
  }

  _makeAmbientParticle(type, randomY = false) {
    const x = Math.random() * this.width;
    const y = randomY ? Math.random() * this.height : -20;
    const size = 3 + Math.random() * 5;
    return {
      type,
      x,
      y,
      vx: (Math.random() - 0.3) * 22,
      vy: 14 + Math.random() * 24,
      size,
      rot: Math.random() * Math.PI * 2,
      vRot: (Math.random() - 0.5) * 2.2,
      phase: Math.random() * Math.PI * 2,
      alpha: 0.45 + Math.random() * 0.4,
    };
  }

  spawnSmoke(x, y, trainType = 'steam') {
    const isSteam = trainType === 'steam' || trainType === 'diesel';
    this.smoke.push({
      x: x + (Math.random() - 0.5) * 4,
      y: y + (Math.random() - 0.5) * 4,
      vx: (Math.random() - 0.5) * 14,
      vy: -18 - Math.random() * 18,
      radius: isSteam ? 5 + Math.random() * 4 : 3 + Math.random() * 2.5,
      alpha: isSteam ? 0.72 : 0.38,
      life: 0,
      maxLife: isSteam ? 1.15 : 0.65,
      tint: trainType === 'diesel' ? 'rgba(235, 228, 220,' : 'rgba(255, 255, 255,',
    });
    if (this.smoke.length > 90) {
      this.smoke.shift();
    }
  }

  spawnCelebration(x, y) {
    const colors = ['#ff6b6b', '#ffd166', '#06d6a0', '#4ea8de', '#ff8fab', '#f77f00'];
    for (let i = 0; i < 55; i += 1) {
      const angle = Math.random() * Math.PI * 2;
      const speed = 70 + Math.random() * 210;
      this.confetti.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 90,
        gravity: 230,
        size: 5 + Math.random() * 6,
        rot: Math.random() * Math.PI * 2,
        vRot: (Math.random() - 0.5) * 9,
        color: colors[i % colors.length],
        isStar: i % 3 === 0,
        life: 0,
        maxLife: 1.9 + Math.random() * 0.8,
      });
    }
  }

  clearTransient() {
    this.smoke = [];
    this.confetti = [];
  }

  update(dt, theme) {
    const clampedDt = Math.min(0.05, dt);
    if (theme) this.setTheme(theme);

    for (let i = 0; i < this.ambient.length; i += 1) {
      const p = this.ambient[i];
      p.phase += clampedDt * 1.8;
      p.x += (p.vx + Math.sin(p.phase) * 14) * clampedDt;
      p.y += p.vy * clampedDt;
      p.rot += p.vRot * clampedDt;

      if (p.y > this.height + 24 || p.x < -30 || p.x > this.width + 30) {
        this.ambient[i] = this._makeAmbientParticle(theme ? theme.particleType : p.type, false);
      }
    }

    for (let i = this.smoke.length - 1; i >= 0; i -= 1) {
      const s = this.smoke[i];
      s.life += clampedDt;
      s.x += s.vx * clampedDt;
      s.y += s.vy * clampedDt;
      s.radius += clampedDt * 10;
      if (s.life >= s.maxLife) {
        this.smoke.splice(i, 1);
      }
    }

    for (let i = this.confetti.length - 1; i >= 0; i -= 1) {
      const c = this.confetti[i];
      c.life += clampedDt;
      c.vy += c.gravity * clampedDt;
      c.vx *= 0.985;
      c.x += c.vx * clampedDt;
      c.y += c.vy * clampedDt;
      c.rot += c.vRot * clampedDt;
      if (c.life >= c.maxLife) {
        this.confetti.splice(i, 1);
      }
    }
  }

  drawAmbient(ctx) {
    ctx.save();
    for (const p of this.ambient) {
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.globalAlpha = p.alpha;

      if (p.type === 'snow') {
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.55, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.type === 'sakura' || p.type === 'petals') {
        ctx.fillStyle = p.type === 'sakura' ? '#ff9ebc' : '#e066a6';
        ctx.beginPath();
        ctx.ellipse(0, 0, p.size * 0.85, p.size * 0.45, 0, 0, Math.PI * 2);
        ctx.fill();
      } else if (p.type === 'leaves') {
        ctx.fillStyle = '#8cc054';
        ctx.beginPath();
        ctx.ellipse(0, 0, p.size * 0.9, p.size * 0.42, 0.3, 0, Math.PI * 2);
        ctx.fill();
      } else {
        // sunmotes / dust
        ctx.fillStyle = p.type === 'dust' ? '#f6b97a' : '#ffe680';
        ctx.beginPath();
        ctx.arc(0, 0, p.size * 0.42, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }
    ctx.restore();
  }

  drawForeground(ctx) {
    ctx.save();
    for (const s of this.smoke) {
      const progress = s.life / s.maxLife;
      const a = Math.max(0, s.alpha * (1 - progress));
      ctx.fillStyle = `${s.tint}${a.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.radius, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const c of this.confetti) {
      const progress = c.life / c.maxLife;
      const alpha = progress > 0.75 ? Math.max(0, (1 - progress) / 0.25) : 1;
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.globalAlpha = alpha;
      ctx.fillStyle = c.color;
      if (c.isStar) {
        this._drawStar(ctx, 0, 0, 5, c.size * 0.75, c.size * 0.36);
      } else {
        ctx.fillRect(-c.size * 0.5, -c.size * 0.28, c.size, c.size * 0.56);
      }
      ctx.restore();
    }
    ctx.restore();
  }

  _drawStar(ctx, cx, cy, spikes, outerR, innerR) {
    let rot = (Math.PI / 2) * 3;
    const step = Math.PI / spikes;
    ctx.beginPath();
    ctx.moveTo(cx, cy - outerR);
    for (let i = 0; i < spikes; i += 1) {
      ctx.lineTo(cx + Math.cos(rot) * outerR, cy + Math.sin(rot) * outerR);
      rot += step;
      ctx.lineTo(cx + Math.cos(rot) * innerR, cy + Math.sin(rot) * innerR);
      rot += step;
    }
    ctx.closePath();
    ctx.fill();
  }
}
