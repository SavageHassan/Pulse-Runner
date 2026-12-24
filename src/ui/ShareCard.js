import { cosmeticById } from '../game/Cosmetics.js';
import { logoSvg } from './Brand.js';

const image = (src) => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });

/** A 1080 × 1350 picture of a finished run. */
export async function drawCard({ score, distance, capsules, isPB }, profile) {
  await document.fonts?.ready;
  const c = document.createElement('canvas'), x = c.getContext('2d'), W = c.width = 1080, H = c.height = 1350;
  const font = (px) => `900 ${px}px ${getComputedStyle(document.documentElement).getPropertyValue('--font') || 'sans-serif'}`;
  const who = cosmeticById(profile.cosmetics.selected);
  const svg = new DOMParser().parseFromString(logoSvg(), 'text/html').querySelector('svg');
  svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  svg.setAttribute('width', 762); svg.setAttribute('height', 424);
  const [logo, runner, coin] = await Promise.all([
    image(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`),
    image(`./images/runners/${who.id}.webp`), image('./images/icons/coin.webp')]);

  const sky = x.createLinearGradient(0, 0, 0, H);
  sky.addColorStop(0, '#1b7781'); sky.addColorStop(0.55, '#ff9d3c'); sky.addColorStop(1, '#e0452a');
  x.fillStyle = sky; x.fillRect(0, 0, W, H);
  x.fillStyle = 'rgba(255,255,255,.1)';
  for (let i = 0; i < 18; i++) { x.beginPath(); x.moveTo(330, 760); x.arc(330, 760, 1400, i * Math.PI / 9, (i + 0.5) * Math.PI / 9); x.fill(); }
  const h = 800, w = h * runner.width / runner.height;
  x.drawImage(runner, 300 - w / 2, 400, w, h);
  x.drawImage(logo, 130, 40, 820, 820 * 424 / 762);

  const say = (text, px, y, fill, width = 480) => {
    x.font = font(px); x.textAlign = 'center'; x.lineJoin = 'round';
    x.lineWidth = px / 5; x.strokeStyle = '#092427'; x.strokeText(text, 800, y, width);
    x.fillStyle = fill; x.fillText(text, 800, y, width);
  };
  say(isPB ? 'NEW BEST!' : 'MY SCORE', 54, 610, '#fff3cf');
  say(Math.floor(score).toLocaleString(), 124, 740, '#ffd23f');
  say(`${Math.floor(distance).toLocaleString()} m`, 80, 870, '#fff');
  x.drawImage(coin, 596, 912, 90, 90);
  say(Math.floor(capsules).toLocaleString(), 80, 985, '#ffd23f', 200);

  x.fillStyle = '#092427'; x.fillRect(0, 1170, W, 180);
  for (let i = 0; i < 27; i++) { x.fillStyle = ['#ffd23f', '#e5398c', '#18b5a5'][i % 3]; x.beginPath(); x.moveTo(i * 40, 1170); x.lineTo(i * 40 + 20, 1196); x.lineTo(i * 40 + 40, 1170); x.fill(); }
  x.font = font(56); x.textAlign = 'center'; x.fillStyle = '#fff3cf'; x.fillText('Can you outrun Chacha?', W / 2, 1285, 980);
  return c;
}

/** Opens the phone's own share sheet, or saves the picture where there is none. */
export async function shareRun(run, profile) {
  if (!run) return null;
  const card = await drawCard(run, profile), blob = await new Promise((r) => card.toBlob(r, 'image/png'));
  const file = new File([blob], 'pulse-runner.png', { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ files: [file], text: `I ran ${Math.floor(run.distance).toLocaleString()} m in Pulse Runner. Can you outrun Chacha?` }); } catch (e) { if (e.name !== 'AbortError') throw e; }
    return null;
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  return 'PICTURE SAVED';
}
