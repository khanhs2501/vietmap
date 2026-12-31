export function attachMapLongPress(
  container: HTMLElement,
  onHold: (x: number, y: number) => void,
): () => void {
  let timer: number | undefined;
  let activePointerId: number | undefined;
  let startX = 0;
  let startY = 0;
  let triggered = false;
  let isTouch = false;

  const clearTimer = () => {
    window.clearTimeout(timer);
    timer = undefined;
    activePointerId = undefined;
  };

  const suppressEvent = (e: Event) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };

  const controller = new AbortController();
  const options: AddEventListenerOptions = { capture: true, signal: controller.signal };

  container.addEventListener(
    'pointerdown',
    (e: PointerEvent) => {
      clearTimer();
      triggered = false;
      isTouch = e.pointerType !== 'mouse';
      if (
        !e.isPrimary ||
        e.button !== 0 ||
        e.ctrlKey ||
        e.shiftKey ||
        !(e.target instanceof Element) ||
        e.target.closest(
          'button, a, .maplibregl-marker, .maplibregl-ctrl, .leaflet-interactive, .leaflet-control, .leaflet-popup',
        )
      ) {
        return;
      }

      activePointerId = e.pointerId;
      startX = e.clientX;
      startY = e.clientY;
      timer = window.setTimeout(() => {
        const rect = container.getBoundingClientRect();
        triggered = true;
        onHold(startX - rect.left, startY - rect.top);
      }, 550);
    },
    options,
  );

  window.addEventListener(
    'pointermove',
    (e: PointerEvent) => {
      if (activePointerId === e.pointerId && Math.hypot(e.clientX - startX, e.clientY - startY) > 9) {
        clearTimer();
      }
    },
    options,
  );
  window.addEventListener('pointerup', clearTimer, options);
  window.addEventListener('pointercancel', clearTimer, options);
  window.addEventListener('blur', clearTimer, options);
  container.addEventListener('wheel', clearTimer, options);

  container.addEventListener(
    'click',
    (e: MouseEvent) => {
      if (triggered) suppressEvent(e);
      triggered = false;
    },
    options,
  );

  container.addEventListener(
    'contextmenu',
    (e: MouseEvent) => {
      if (isTouch || (e instanceof PointerEvent && e.pointerType === 'touch')) {
        suppressEvent(e);
      }
    },
    options,
  );

  return () => {
    clearTimer();
    controller.abort();
  };
}
