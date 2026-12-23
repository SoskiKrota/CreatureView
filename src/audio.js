// Звук целиком на WebAudio: ни файлов, ни пакетов, всё синтезируется.
// AudioContext создаётся только после первого нажатия клавиши или мыши.

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const TC = 0.2; // время сглаживания громкости, с
const OFFS = [[8, 0], [-8, 0], [0, 8], [0, -8]]; // точки вокруг игрока для поиска воды

export function createAudio() {
  let ctx = null, out, muffle, noise, hum, echo, wind, surf, rustle, flap;
  let volume = 0.5, wingPhase = 0, bubbleT = 0, chirpT = 3, above, lastDef = null;

  // Непрерывный шум через фильтр; LFO (rate, depth) даёт порывы или трепет
  function noiseChain(type, freq, q, rate, depth) {
    const src = ctx.createBufferSource();
    src.buffer = noise;
    src.loop = true;
    src.start();
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = 0;
    const m = ctx.createGain(); // множитель: 1 ± depth в такт LFO
    m.gain.value = 1;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = rate;
    lfo.start();
    const d = ctx.createGain();
    d.gain.value = depth;
    lfo.connect(d).connect(m.gain);
    src.connect(f).connect(g).connect(m).connect(muffle);
    return { f, g };
  }

  // Короткий тон с плавной огибающей (птицы, плюх, звуки из play)
  function tone(f0, f1, t, dur, vol, type = 'sine', dest = null) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.02, dur / 4));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(dest || muffle);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  // Короткий шумовой всплеск с ходящим фильтром
  function burst(f0, f1, t, dur, vol) {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noise;
    f.type = 'bandpass'; f.Q.value = 0.8;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(muffle);
    s.start(t, Math.random() * 1.5);
    s.stop(t + dur + 0.02);
  }

  // Чириканье: несколько коротких нот с разной интонацией
  function chirp(t) {
    const n = 2 + ((Math.random() * 3) | 0);
    const f = 2600 + Math.random() * 1600;
    for (let i = 0; i < n; i++) {
      const up = Math.random() < 0.5;
      tone(f * (1 + 0.1 * i), up ? f * 1.35 : f * 0.8, t + i * (0.12 + Math.random() * 0.08), 0.07 + Math.random() * 0.05, 0.04);
    }
  }

  function play(name) {
    if (!ctx) return;
    const t = ctx.currentTime;
    if (name === 'splash') { burst(2500, 400, t, 0.45, 0.3); tone(900, 300, t, 0.2, 0.12); }
    else if (name === 'catch') { tone(660, 660, t, 0.1, 0.2, 'triangle'); tone(990, 990, t + 0.09, 0.14, 0.2, 'triangle'); }
    else if (name === 'boost') { tone(180, 720, t, 0.3, 0.08, 'sawtooth'); burst(600, 3000, t, 0.3, 0.2); }
    else if (name === 'echo') tone(1400, 1100, t, 0.5, 0.2, 'sine', echo);
  }

  function start() {
    if (ctx) return;
    ctx = new AudioContext();
    out = ctx.createGain();
    out.gain.value = volume;
    out.connect(ctx.destination);
    muffle = ctx.createBiquadFilter(); // глушение под водой
    muffle.type = 'lowpass';
    muffle.frequency.value = 20000;
    muffle.connect(out);
    // 2 с белого шума, зацикливается; фильтры и LFO прячут повтор
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    wind = noiseChain('bandpass', 400, 0.7, 0.13, 0.3);
    surf = noiseChain('lowpass', 700, 0.5, 0.25, 0.5);
    rustle = noiseChain('highpass', 3000, 0.8, 5, 0.4);
    flap = noiseChain('bandpass', 1500, 1.2, 1, 0); // взмахи: огибающая задаётся на каждый взмах
    const hs = ctx.createOscillator();
    hs.frequency.value = 55;
    hum = ctx.createGain();
    hum.gain.value = 0;
    hs.connect(hum).connect(muffle);
    hs.start();
    // эхо: вход -> линия задержки с обратной связью -> выход
    const dl = ctx.createDelay(1);
    dl.delayTime.value = 0.28;
    const fb = ctx.createGain(); fb.gain.value = 0.45;
    const ec = ctx.createGain(); ec.gain.value = 0.6;
    echo = ctx.createGain();
    echo.connect(dl);
    dl.connect(fb).connect(dl);
    dl.connect(ec).connect(muffle);
    ctx.resume?.();
    for (const e of ['keydown', 'pointerdown']) removeEventListener(e, start);
  }
  for (const e of ['keydown', 'pointerdown']) addEventListener(e, start);

  return {
    update(dt, { def, state, world, camera }) {
      if (!ctx) return;
      const t = ctx.currentTime, p = camera.position, wl = world.waterLevel;
      const under = p.y < wl, name = def?.name;
      // вода рядом: самая низкая точка вокруг игрока
      let low = world.heightAt(p.x, p.z);
      for (let i = 0; i < 4; i++) low = Math.min(low, world.heightAt(p.x + OFFS[i][0], p.z + OFFS[i][1]));
      const near = clamp(1 - (low - wl) / 6, 0, 1) * clamp(1 - (p.y - wl) / 40, 0, 1);
      const sp = clamp((state.speed ?? 0) / 25, 0, 1);
      const anim = Math.max(0, state.animSpeed ?? 1);

      muffle.frequency.setTargetAtTime(under ? 350 : 20000, t, 0.1);
      hum.gain.setTargetAtTime(under ? 0.05 : 0, t, 0.1);
      wind.f.frequency.setTargetAtTime(300 + 900 * sp, t, TC);
      wind.g.gain.setTargetAtTime(0.06 + 0.2 * sp, t, TC);
      surf.g.gain.setTargetAtTime(0.3 * near, t, 0.5);
      rustle.g.gain.setTargetAtTime(name === 'insect' ? 0.035 * Math.min(anim, 2) : 0, t, TC);

      if (name === 'bird' && anim > 0.05) {
        wingPhase += dt * anim * 4;
        if (wingPhase >= 1) {
          wingPhase %= 1;
          const g = flap.g.gain;
          g.cancelScheduledValues(t);
          g.setValueAtTime(0.0001, t);
          g.exponentialRampToValueAtTime(0.35, t + 0.015);
          g.exponentialRampToValueAtTime(0.0001, t + 0.09);
        }
      }

      if (!under && low > wl + 1.5) {
        if ((chirpT -= dt) <= 0) { chirp(t); chirpT = 4 + Math.random() * 8; }
      } else chirpT = Math.max(chirpT, 3);

      if (under && (bubbleT -= dt) <= 0) { tone(400, 1000, t, 0.06, 0.03); bubbleT = 0.2 + Math.random() * 0.6; }

      // переход через уровень воды -> всплеск
      if (def !== lastDef) { lastDef = def; above = undefined; }
      const up = state.pos.y > wl;
      if (above !== undefined && up !== above) play('splash');
      above = up;
    },
    setVolume(v) {
      volume = clamp(v, 0, 1);
      if (ctx) out.gain.setTargetAtTime(volume, ctx.currentTime, TC);
    },
    play,
  };
}
