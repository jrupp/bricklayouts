/*!
 * Copyright (c) 2026 BrickLayouts. All rights reserved.
 */

import { ImageCropController } from "../../src/controller/imageCropController.js";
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
    requestAnimationFrame(() => {
      if (dialog.dataset.open === 'true') {
        delete dialog.dataset.open;
        closedWhileAttached.push(dialog.isConnected);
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

      // Zooming in selects a smaller region of the image, about its centre.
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
      // selection's centre, which is where the fingers are.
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
