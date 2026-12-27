/*!
 * Copyright (c) 2026 BrickLayouts. All rights reserved.
 */

import {
  FULL_SCREEN_QUERY,
  ImageCropController,
} from "../../src/controller/imageCropController.js";
import { Application, Texture } from "../../src/pixi.mjs";

/**
 * The crop dialog's result is what decides whether the editor carries on or is
 * left, and leaving the editor removes the dialog. These specs pin down when
 * that result arrives relative to the dialog closing.
 */
describe("ImageCropController", function () {
  /** Whether each dialog was still in the page at the moment it closed. */
  let closedWhileAttached;
  let texture;

  /**
   * Stands in for BeerCSS's `ui()` on a dialog. Like BeerCSS, it toggles the
   * dialog on the next animation frame rather than straight away, and at that
   * point needs the dialog still in the page to find its overlay, which is the
   * dialog's previous sibling.
   */
  function beerUi(selector) {
    const dialog = document.querySelector(selector);
    if (!dialog) {
      return;
    }
    // A frame can land after its spec has ended, so log to this spec's own array.
    const closed = closedWhileAttached;
    requestAnimationFrame(() => {
      if (dialog.dataset.open === 'true') {
        delete dialog.dataset.open;
        closed.push(dialog.isConnected);
        dialog.dispatchEvent(new Event('close'));
      } else {
        dialog.dataset.open = 'true';
      }
    });
  }

  const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

  /** Waits until the crop dialog has finished opening. */
  async function waitForOpenDialog() {
    for (let i = 0; i < 200; i += 1) {
      if (document.getElementById('editorCropDialog')?.dataset.open === 'true') {
        return document.getElementById('editorCropDialog');
      }
      // eslint-disable-next-line no-await-in-loop
      await nextFrame();
    }
    throw new Error('The crop dialog never opened');
  }

  beforeEach(function () {
    if (!window.ui) {
      window.ui = () => {};
    }
    closedWhileAttached = [];
    spyOn(window, 'ui').and.callFake(beerUi);
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 32;
    texture = Texture.from(canvas);
  });

  afterEach(function () {
    document.getElementById('editorCropDialog')?.remove();
  });

  it("resolves a cancel only once the dialog has closed", async function () {
    let result;
    const pending = new ImageCropController().show(texture, 32, 32)
      .then((value) => { result = value; });
    const dialog = await waitForOpenDialog();

    dialog.querySelector('#editorCropDialogCancel').click();
    // A caller leaving the editor here would remove the dialog out from under
    // BeerCSS, which has not closed it yet.
    await Promise.resolve();
    expect(result).toBeUndefined();

    await pending;
    expect(result).toBeNull();
    expect(closedWhileAttached).toEqual([true]);
    expect(document.getElementById('editorCropDialog')).toBeNull();
  });

  it("treats the X button as a cancel", async function () {
    const pending = new ImageCropController().show(texture, 32, 32);
    const dialog = await waitForOpenDialog();

    dialog.querySelector('#editorCropDialogClose').click();

    expect(await pending).toBeNull();
    expect(closedWhileAttached).toEqual([true]);
    expect(document.getElementById('editorCropDialog')).toBeNull();
  });

  it("keeps the whole dialog within the screen's height", async function () {
    const pending = new ImageCropController().show(texture, 32, 32);
    const dialog = await waitForOpenDialog();

    expect(dialog.querySelector('#editorCropDialogInstructions').textContent)
      .toContain('The highlighted region will be used.');
    // At least the minimum canvas height is always kept, so only a screen tall
    // enough for that can hold the rest of the dialog.
    if (window.innerHeight * 0.8 - (dialog.offsetHeight
      - dialog.querySelector('#editorCropCanvasHost').offsetHeight) >= 160) {
      expect(dialog.offsetHeight).toBeLessThanOrEqual(Math.floor(window.innerHeight * 0.8));
    }

    dialog.querySelector('#editorCropDialogCancel').click();
    await pending;
  });

  describe("on a phone", function () {
    /** Makes the page answer the media queries as a phone of this size would. */
    function asPhone(fullScreen) {
      const realMatchMedia = window.matchMedia.bind(window);
      spyOn(window, 'matchMedia').and.callFake((query) => (query === FULL_SCREEN_QUERY
        ? { matches: fullScreen, media: query }
        : realMatchMedia(query)));
    }

    it("fills the whole screen", async function () {
      asPhone(true);
      const pending = new ImageCropController().show(texture, 32, 32);
      const dialog = await waitForOpenDialog();
      const host = dialog.querySelector('#editorCropCanvasHost');

      expect(dialog.classList).toContain('max');
      expect(dialog.classList).not.toContain('border');
      expect(dialog.classList).not.toContain('small-round');
      expect(dialog.querySelector('header').classList).toContain('no-round');
      // The image is as wide as the screen, less the content's padding, and
      // no longer held to 540px high.
      expect(host.style.width).toBe(`${Math.max(160, window.innerWidth - 16)}px`);
      const height = parseFloat(host.style.height);
      expect(height).toBeLessThanOrEqual(Math.max(160, window.innerHeight));
      if (window.innerHeight > 1000) expect(height).toBeGreaterThan(540);

      dialog.querySelector('#editorCropDialogCancel').click();
      await pending;
    });

    it("stays a floating dialog on a larger screen", async function () {
      asPhone(false);
      const pending = new ImageCropController().show(texture, 32, 32);
      const dialog = await waitForOpenDialog();

      expect(dialog.classList).not.toContain('max');
      expect(dialog.classList).toContain('border');
      const width = Math.min(720, Math.max(320, Math.floor(window.innerWidth * 0.7)));
      expect(dialog.querySelector('#editorCropCanvasHost').style.width).toBe(`${width}px`);
      expect(parseFloat(dialog.querySelector('#editorCropCanvasHost').style.height))
        .toBeLessThanOrEqual(540);

      dialog.querySelector('#editorCropDialogCancel').click();
      await pending;
    });
  });

  it("resolves a confirmed crop only once the dialog has closed", async function () {
    let result;
    const pending = new ImageCropController().show(texture, 32, 32)
      .then((value) => { result = value; });
    const dialog = await waitForOpenDialog();

    dialog.querySelector('#editorCropDialogConfirm').click();
    await Promise.resolve();
    expect(result).toBeUndefined();

    await pending;
    expect(result).toEqual(jasmine.any(Texture));
    expect(closedWhileAttached).toEqual([true]);
  });

  it("treats the dialog being closed from outside as a cancel", async function () {
    const destroy = spyOn(Application.prototype, 'destroy').and.callThrough();
    const pending = new ImageCropController().show(texture, 32, 32);
    const dialog = await waitForOpenDialog();

    // What BeerCSS does on Escape or a click on the overlay: neither button is
    // involved, the dialog just closes.
    window.ui.calls.reset();
    dialog.dispatchEvent(new Event('close'));

    expect(await pending).toBeNull();
    expect(destroy).toHaveBeenCalled();
    expect(document.getElementById('editorCropDialog')).toBeNull();
    // Already closed, so toggling it again would reopen it.
    expect(window.ui).not.toHaveBeenCalled();
  });

  describe("keyboard", function () {
    /**
     * Opens the dialog, sends the keys to its canvas (or to the element
     * `pickTarget` chooses), and confirms the crop.
     */
    async function cropWithKeysAt(pickTarget, ...keys) {
      const pending = new ImageCropController().show(texture, 32, 32);
      const dialog = await waitForOpenDialog();
      const canvas = dialog.querySelector('canvas');
      const target = pickTarget(dialog, canvas);
      const events = keys.map((key) => {
        const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
        target.dispatchEvent(event);
        return event;
      });
      dialog.querySelector('#editorCropDialogConfirm').click();
      return { frame: (await pending).frame, canvas, events };
    }

    const cropWithKeys = (...keys) => cropWithKeysAt((dialog, canvas) => canvas, ...keys);

    it("makes the image focusable and describes the keys", async function () {
      const { canvas } = await cropWithKeys();

      expect(canvas.tabIndex).toBe(0);
      // Focused when the dialog opens, rather than the X, which Enter would press.
      expect(canvas.hasAttribute('autofocus')).toBeTrue();
      expect(canvas.getAttribute('aria-label')).toContain('arrow keys');
    });

    it("zooms in with + and back out with -", async function () {
      const { frame: start } = await cropWithKeys();
      const { frame: zoomed } = await cropWithKeys('+');
      const { frame: back } = await cropWithKeys('+', '-');

      // Zooming in selects a smaller region of the image, about its center.
      expect(zoomed.width).toBeLessThan(start.width);
      expect(zoomed.x + zoomed.width / 2).toBeCloseTo(start.x + start.width / 2, 5);
      expect(back.width).toBeCloseTo(start.width, 5);
    });

    it("moves the selection over the image with the arrow keys", async function () {
      // The 64x32 image is twice as wide as the square selection, so it has room
      // to move sideways but not up and down.
      const { frame: start } = await cropWithKeys();
      const { frame: left } = await cropWithKeys('ArrowLeft');
      const { frame: right } = await cropWithKeys('ArrowRight');
      const { frame: pinnedUp } = await cropWithKeys('ArrowUp');
      const { frame: pinnedDown } = await cropWithKeys('ArrowDown');

      // The selection moves the way the arrow points, over a still image.
      expect(left.x).toBeLessThan(start.x);
      expect(right.x).toBeGreaterThan(start.x);
      expect(pinnedUp.y).toBe(start.y);
      expect(pinnedDown.y).toBe(start.y);
    });

    it("moves the selection up and down with the arrow keys", async function () {
      // Zooming in leaves room to move up and down as well.
      const { frame: start } = await cropWithKeys('+', '+');
      const { frame: up } = await cropWithKeys('+', '+', 'ArrowUp');
      const { frame: down } = await cropWithKeys('+', '+', 'ArrowDown');

      expect(up.y).toBeLessThan(start.y);
      expect(down.y).toBeGreaterThan(start.y);
    });

    it("keeps the keys it uses away from the layout's own shortcuts", async function () {
      const reachedWindow = [];
      const onWindowKey = (event) => reachedWindow.push(event.key);
      window.addEventListener('keydown', onWindowKey);
      try {
        const { events } = await cropWithKeys('ArrowRight', '-', 'Escape');

        expect(reachedWindow).toEqual(['Escape']);
        expect(events.map((event) => event.defaultPrevented)).toEqual([true, true, false]);
      } finally {
        window.removeEventListener('keydown', onWindowKey);
      }
    });

    it("moves the selection without anything in the dialog being focused", async function () {
      const { frame: start } = await cropWithKeys();
      const { frame: moved } = await cropWithKeysAt(() => document.body, 'ArrowLeft');
      const { frame: zoomed } = await cropWithKeysAt(() => document.body, '+');

      expect(moved.x).toBeLessThan(start.x);
      expect(zoomed.width).toBeLessThan(start.width);
    });

    it("moves the selection while one of the dialog's buttons is focused", async function () {
      const { frame: start } = await cropWithKeys();
      const { frame: moved } = await cropWithKeysAt(
        (dialog) => dialog.querySelector('#editorCropDialogClose'),
        'ArrowLeft',
      );

      expect(moved.x).toBeLessThan(start.x);
    });

    it("keeps the layout's other shortcuts from acting behind the dialog", async function () {
      const reachedWindow = [];
      const onWindowKey = (event) => reachedWindow.push(event.key);
      window.addEventListener('keydown', onWindowKey);
      try {
        const { events } = await cropWithKeysAt(() => document.body, 'Delete', 'z', 'r', 'Tab');

        expect(reachedWindow).toEqual([]);
        // Left to the browser: Tab still moves focus around the dialog.
        expect(events.some((event) => event.defaultPrevented)).toBeFalse();
      } finally {
        window.removeEventListener('keydown', onWindowKey);
      }
    });

    it("lets keys reach the layout again once the dialog has gone", async function () {
      const reachedWindow = [];
      const onWindowKey = (event) => reachedWindow.push(event.key);
      window.addEventListener('keydown', onWindowKey);
      try {
        const pending = new ImageCropController().show(texture, 32, 32);
        const dialog = await waitForOpenDialog();
        dialog.querySelector('#editorCropDialogCancel').click();
        await pending;
        document.body.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }),
        );

        // Left the editor while open, which removes it without closing it.
        const abandoned = new ImageCropController().show(texture, 32, 32);
        const detached = await waitForOpenDialog();
        detached.remove();
        document.body.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }),
        );

        expect(reachedWindow).toEqual(['ArrowUp', 'ArrowDown']);

        // Removal fires no close, so close it here to destroy its application
        // rather than leave its ticker and WebGL context to later specs.
        detached.dispatchEvent(new Event('close'));
        await abandoned;
      } finally {
        window.removeEventListener('keydown', onWindowKey);
      }
    });
  });

  describe("zoom", function () {
    /** Opens the dialog for the given target size and returns it with its canvas. */
    async function open(source, targetW, targetH) {
      const pending = new ImageCropController().show(source, targetW, targetH);
      const dialog = await waitForOpenDialog();
      // The stand-in ui() does not show it, and a hidden canvas has no position
      // for the pinch to be measured against.
      dialog.show();
      const canvas = dialog.querySelector('canvas');
      // Synthetic pointers have nothing to capture.
      canvas.setPointerCapture = () => {};
      canvas.releasePointerCapture = () => {};
      const confirm = async () => {
        dialog.querySelector('#editorCropDialogConfirm').click();
        return (await pending).frame;
      };
      return { canvas, confirm };
    }

    const pointer = (canvas, type, pointerId, clientX, clientY) => {
      canvas.dispatchEvent(new PointerEvent(type, {
        pointerId, clientX, clientY, bubbles: true, cancelable: true,
      }));
    };

    it("pinches about the point between the fingers", async function () {
      const start = await (await open(texture, 32, 32)).confirm();

      const { canvas, confirm } = await open(texture, 32, 32);
      const rect = canvas.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      pointer(canvas, 'pointerdown', 1, cx - 20, cy);
      pointer(canvas, 'pointerdown', 2, cx + 20, cy);
      pointer(canvas, 'pointermove', 1, cx - 40, cy);
      pointer(canvas, 'pointermove', 2, cx + 40, cy);
      pointer(canvas, 'pointerup', 1, cx - 40, cy);
      pointer(canvas, 'pointerup', 2, cx + 40, cy);
      const pinched = await confirm();

      // Spreading the fingers to twice the distance doubles the zoom, about the
      // selection's center, which is where the fingers are.
      expect(pinched.width).toBeCloseTo(start.width / 2, 5);
      expect(pinched.x + pinched.width / 2).toBeCloseTo(start.x + start.width / 2, 5);
      expect(pinched.y + pinched.height / 2).toBeCloseTo(start.y + start.height / 2, 5);
    });

    it("keeps the selection's shape however far it is zoomed in", async function () {
      const canvas = document.createElement('canvas');
      canvas.width = 200;
      canvas.height = 200;
      const square = Texture.from(canvas);
      const { canvas: view, confirm } = await open(square, 20, 1);
      for (let i = 0; i < 100; i += 1) {
        view.dispatchEvent(new KeyboardEvent('keydown', { key: '+', bubbles: true }));
      }
      const frame = await confirm();

      expect(frame.width / frame.height).toBeCloseTo(20, 5);
      expect(frame.height).toBeGreaterThanOrEqual(1 - 1e-9);
      expect(frame.x + frame.width).toBeLessThanOrEqual(200 + 1e-9);
      expect(frame.y + frame.height).toBeLessThanOrEqual(200 + 1e-9);
    });
  });

  describe("rotation", function () {
    /**
     * A 64x32 image, red on its left half and blue on its right, so the
     * square crop taken from its center is red on the left and blue on the
     * right until it is turned.
     */
    function halvesTexture() {
      const canvas = document.createElement('canvas');
      canvas.width = 64;
      canvas.height = 32;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ff0000';
      ctx.fillRect(0, 0, 32, 32);
      ctx.fillStyle = '#0000ff';
      ctx.fillRect(32, 0, 32, 32);
      return Texture.from(canvas);
    }

    /** Opens the dialog and returns it with a function that confirms the crop. */
    async function open(source = texture) {
      const pending = new ImageCropController().show(source, 32, 32);
      const dialog = await waitForOpenDialog();
      const confirm = async () => {
        dialog.querySelector('#editorCropDialogConfirm').click();
        return pending;
      };
      return { dialog, confirm };
    }

    const click = (dialog, id) => dialog.querySelector(`#${id}`).click();
    const press = (target, key) => target.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
    );
    /** Moves the angle slider as a user would, which fires `input`. */
    const slide = (dialog, degrees) => {
      const input = dialog.querySelector('#editorCropAngle');
      input.value = String(degrees);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };

    /** The red, green, blue and alpha at (x, y) of a texture's own image. */
    const rgbaAt = (result, x, y) => {
      const { resource } = result.source;
      const canvas = document.createElement('canvas');
      canvas.width = resource.width;
      canvas.height = resource.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(resource, 0, 0);
      return Array.from(ctx.getImageData(x, y, 1, 1).data);
    };
    /** The color at (x, y) of a texture's own image. */
    const colorAt = (result, x, y) => rgbaAt(result, x, y).slice(0, 3);
    const RED = [255, 0, 0];
    const BLUE = [0, 0, 255];

    it("offers a 1 degree slider from -45 to 45 and quarter-turn buttons", async function () {
      const { dialog, confirm } = await open();
      const input = dialog.querySelector('#editorCropAngle');

      expect(input.type).toBe('range');
      expect([input.min, input.max, input.step, input.value]).toEqual(['-45', '45', '1', '0']);
      expect(dialog.querySelector('#editorCropRotateLeft')).not.toBeNull();
      expect(dialog.querySelector('#editorCropRotateRight')).not.toBeNull();
      expect(dialog.querySelector('#editorCropRotateReset')).not.toBeNull();
      expect(dialog.querySelector('#editorCropDialogInstructions').textContent)
        .toContain('rotate');
      await confirm();
    });

    it("shows the slider's angle", async function () {
      const { dialog, confirm } = await open();
      const value = dialog.querySelector('#editorCropAngleValue');

      slide(dialog, 7);
      expect(value.textContent).toBe('+7°');
      slide(dialog, -12);
      expect(value.textContent).toBe('-12°');
      click(dialog, 'editorCropRotateReset');
      expect(value.textContent).toBe('0°');
      expect(dialog.querySelector('#editorCropAngle').value).toBe('0');
      await confirm();
    });

    it("turns the crop a quarter turn clockwise with the right button", async function () {
      const { dialog, confirm } = await open(halvesTexture());
      click(dialog, 'editorCropRotateRight');
      const result = await confirm();

      // The image's left half, red, is now at the top.
      expect([result.width, result.height]).toEqual([32, 32]);
      expect(colorAt(result, 16, 4)).toEqual(RED);
      expect(colorAt(result, 16, 27)).toEqual(BLUE);
    });

    it("gives a turned crop that a renderer extracts as its own pixels", async function () {
      const { dialog, confirm } = await open(halvesTexture());
      click(dialog, 'editorCropRotateRight');
      const result = await confirm();

      // Saving or downloading a MOC extracts its texture like this.
      const app = new Application();
      await app.init({ width: 8, height: 8 });
      try {
        const extracted = app.renderer.extract.canvas({ target: result });
        const ctx = extracted.getContext('2d');
        const pixel = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3));
        expect([extracted.width, extracted.height]).toEqual([32, 32]);
        expect(pixel(16, 4)).toEqual(RED);
        expect(pixel(16, 27)).toEqual(BLUE);
      } finally {
        app.destroy({ removeView: true }, { children: true });
        result.destroy(true);
      }
    });

    it("turns the crop a quarter turn counterclockwise with the left button", async function () {
      const { dialog, confirm } = await open(halvesTexture());
      click(dialog, 'editorCropRotateLeft');
      const result = await confirm();

      expect(colorAt(result, 16, 4)).toEqual(BLUE);
      expect(colorAt(result, 16, 27)).toEqual(RED);
    });

    it("turns the image upside down with two quarter turns", async function () {
      const { dialog, confirm } = await open(halvesTexture());
      click(dialog, 'editorCropRotateRight');
      click(dialog, 'editorCropRotateRight');
      const result = await confirm();

      expect(colorAt(result, 4, 16)).toEqual(BLUE);
      expect(colorAt(result, 27, 16)).toEqual(RED);
    });

    it("crops as before once the turns add up to none", async function () {
      const { frame: start } = await (await open()).confirm();

      const four = await open();
      for (let i = 0; i < 4; i += 1) click(four.dialog, 'editorCropRotateRight');
      const { frame: full } = await four.confirm();

      const back = await open();
      click(back.dialog, 'editorCropRotateRight');
      click(back.dialog, 'editorCropRotateLeft');
      const { frame: undone } = await back.confirm();

      const reset = await open();
      click(reset.dialog, 'editorCropRotateLeft');
      slide(reset.dialog, 20);
      click(reset.dialog, 'editorCropRotateReset');
      const { frame: wasReset } = await reset.confirm();

      for (const frame of [full, undone, wasReset]) {
        expect(frame.x).toBeCloseTo(start.x, 5);
        expect(frame.y).toBeCloseTo(start.y, 5);
        expect(frame.width).toBeCloseTo(start.width, 5);
        expect(frame.height).toBeCloseTo(start.height, 5);
      }
    });

    it("zooms in as the image tilts, and back out as it straightens", async function () {
      const { frame: start } = await (await open()).confirm();

      const tilted = await open();
      slide(tilted.dialog, 10);
      const result = await tilted.confirm();

      // Covering a square turned by 10 degrees takes cos 10 + sin 10 times the
      // zoom, so the crop takes that much less of the image.
      const factor = Math.cos(Math.PI / 18) + Math.sin(Math.PI / 18);
      expect(result.width).toBe(Math.round(start.width / factor));
      expect(result.height).toBe(Math.round(start.height / factor));

      const straightened = await open();
      slide(straightened.dialog, 30);
      slide(straightened.dialog, 0);
      const { frame } = await straightened.confirm();
      expect(frame.width).toBeCloseTo(start.width, 5);
    });

    it("keeps the image covering the turned selection", async function () {
      const { dialog, confirm } = await open(halvesTexture());
      slide(dialog, 45);
      // Try to drag the image as far off the selection as the keys allow.
      for (let i = 0; i < 20; i += 1) press(document.body, 'ArrowRight');
      const result = await confirm();

      // No transparent corners. Two pixels in, clear of the smoothing where a
      // corner meets the image's edge.
      const { width, height } = result;
      const far = [width - 3, height - 3];
      for (const [x, y] of [[2, 2], [far[0], 2], [2, far[1]], far]) {
        expect(rgbaAt(result, x, y)[3]).toBe(255);
      }
    });

    it("moves the selection the way the arrow points on screen after a turn", async function () {
      // Zoomed in so there is room to move, then turned back before
      // confirming so the result is a plain frame of the image.
      const zoomedIn = await open();
      press(document.body, '+');
      press(document.body, '+');
      const { frame: start } = await zoomedIn.confirm();

      const moved = await open();
      press(document.body, '+');
      press(document.body, '+');
      click(moved.dialog, 'editorCropRotateRight');
      // With the image turned clockwise, the screen's right is the image's up.
      press(document.body, 'ArrowRight');
      click(moved.dialog, 'editorCropRotateReset');
      const { frame } = await moved.confirm();

      expect(frame.y).toBeLessThan(start.y);
      expect(frame.x).toBeCloseTo(start.x, 5);
    });

    it("drags the image the way the pointer moves on screen after a turn", async function () {
      const zoomedIn = await open();
      press(document.body, '+');
      press(document.body, '+');
      const { frame: start } = await zoomedIn.confirm();

      const { dialog, confirm } = await open();
      dialog.show();
      const canvas = dialog.querySelector('canvas');
      canvas.setPointerCapture = () => {};
      canvas.releasePointerCapture = () => {};
      press(document.body, '+');
      press(document.body, '+');
      click(dialog, 'editorCropRotateRight');
      const pointer = (type, clientX) => canvas.dispatchEvent(new PointerEvent(type, {
        pointerId: 1, clientX, clientY: 50, bubbles: true, cancelable: true,
      }));
      // Dragging right moves the image right on screen, which, turned
      // clockwise, is towards the image's top, so the selection ends lower.
      pointer('pointerdown', 100);
      pointer('pointermove', 105);
      pointer('pointerup', 105);
      click(dialog, 'editorCropRotateReset');
      const { frame } = await confirm();

      expect(frame.y).toBeGreaterThan(start.y);
      expect(frame.x).toBeCloseTo(start.x, 5);
    });

    it("leaves the slider's arrow keys to the slider", async function () {
      const { frame: start } = await (await open()).confirm();
      const reachedWindow = [];
      const onWindowKey = (event) => reachedWindow.push(event.key);
      window.addEventListener('keydown', onWindowKey);
      try {
        const { dialog, confirm } = await open();
        const input = dialog.querySelector('#editorCropAngle');
        const event = new KeyboardEvent('keydown', {
          key: 'ArrowLeft', bubbles: true, cancelable: true,
        });
        input.dispatchEvent(event);
        const { frame } = await confirm();

        expect(event.defaultPrevented).toBeFalse();
        expect(reachedWindow).toEqual([]);
        expect(frame.x).toBe(start.x);
      } finally {
        window.removeEventListener('keydown', onWindowKey);
      }
    });
  });

  it("gives up without opening the dialog when the crop view cannot start", async function () {
    spyOn(Application.prototype, 'init').and.rejectWith(new Error('no WebGL'));
    spyOn(console, 'error');

    const result = await new ImageCropController().show(texture, 32, 32);

    expect(result).toBeNull();
    // ui() toggles, so calling it here would have opened the dialog.
    expect(window.ui).not.toHaveBeenCalled();
    expect(document.getElementById('editorCropDialog')).toBeNull();
  });

  describe("cancel", function () {
    it("takes the dialog down as a cancel and destroys its application", async function () {
      const destroy = spyOn(Application.prototype, 'destroy').and.callThrough();
      const crop = new ImageCropController();
      const pending = crop.show(texture, 32, 32);
      await waitForOpenDialog();

      crop.cancel();

      expect(await pending).toBeNull();
      expect(document.getElementById('editorCropDialog')).toBeNull();
      expect(destroy).toHaveBeenCalled();
    });

    it("takes BeerCSS's overlay down with an open dialog", async function () {
      const crop = new ImageCropController();
      const pending = crop.show(texture, 32, 32);
      const dialog = await waitForOpenDialog();
      // What BeerCSS's ui() leaves behind on opening: an active overlay just
      // before the dialog, and the dialog open.
      const overlay = document.createElement('div');
      overlay.className = 'overlay active';
      dialog.before(overlay);
      dialog.show();

      crop.cancel();

      expect(await pending).toBeNull();
      expect(overlay.isConnected).toBeFalse();
    });

    it("cancels a crop that was chosen but has not finished closing", async function () {
      const crop = new ImageCropController();
      const pending = crop.show(texture, 32, 32);
      (await waitForOpenDialog()).querySelector('#editorCropDialogConfirm').click();

      crop.cancel();

      expect(await pending).toBeNull();
    });

    it("lets keys reach the layout again", async function () {
      const reachedWindow = [];
      const onWindowKey = (event) => reachedWindow.push(event.key);
      window.addEventListener('keydown', onWindowKey);
      try {
        const crop = new ImageCropController();
        const pending = crop.show(texture, 32, 32);
        await waitForOpenDialog();
        crop.cancel();
        await pending;

        document.body.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }),
        );

        expect(reachedWindow).toEqual(['ArrowUp']);
      } finally {
        window.removeEventListener('keydown', onWindowKey);
      }
    });

    it("does nothing when there is no dialog to cancel", async function () {
      const crop = new ImageCropController();
      expect(() => crop.cancel()).not.toThrow();

      const pending = crop.show(texture, 32, 32);
      (await waitForOpenDialog()).querySelector('#editorCropDialogCancel').click();
      await pending;

      expect(() => crop.cancel()).not.toThrow();
    });
  });
});
