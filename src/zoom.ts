// Wheel zooms the container's SVG around the cursor, mouse drag pans, double-click shows it whole again.
// The SVG is replaced on every render, which resets the view.
export function zoomable(container: HTMLElement) {
  const svg = () => container.querySelector<SVGSVGElement>(':scope > svg');
  const home = (s: SVGSVGElement) => (s.dataset.home ??= s.getAttribute('viewBox')!).split(' ').map(Number);
  const set = (s: SVGSVGElement, box: number[]) => s.setAttribute('viewBox', box.map(v => Number(v.toFixed(4))).join(' '));
  container.addEventListener('wheel', event => {
    const s = svg();
    if (!s) return;
    event.preventDefault();
    const [, , homeW] = home(s);
    const { x, y, width, height } = s.viewBox.baseVal;
    const scale = Math.max(homeW / 40 / width, Math.exp(event.deltaY * (event.ctrlKey ? 0.01 : 0.002)));
    if (width * scale >= homeW) { set(s, home(s)); return; }
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(s.getScreenCTM()!.inverse());
    set(s, [p.x - (p.x - x) * scale, p.y - (p.y - y) * scale, width * scale, height * scale]);
  }, { passive: false });
  container.addEventListener('pointerdown', event => {
    const s = svg();
    if (!s || event.button !== 0 || event.pointerType === 'touch') return;
    home(s);
    const { x, y, width, height } = s.viewBox.baseVal;
    const unit = 1 / s.getScreenCTM()!.a;
    const [startX, startY] = [event.clientX, event.clientY];
    container.setPointerCapture(event.pointerId);
    container.classList.add('panning');
    const move = (e: PointerEvent) => set(s, [x - (e.clientX - startX) * unit, y - (e.clientY - startY) * unit, width, height]);
    const end = () => {
      container.removeEventListener('pointermove', move);
      container.classList.remove('panning');
    };
    container.addEventListener('pointermove', move);
    container.addEventListener('pointerup', end, { once: true });
    container.addEventListener('pointercancel', end, { once: true });
  });
  container.addEventListener('dblclick', () => {
    const s = svg();
    if (s) set(s, home(s));
  });
}
