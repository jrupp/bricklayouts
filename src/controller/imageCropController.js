/*!
 * Copyright (c) 2026 BrickLayouts. All rights reserved.
 */

import { Application, Container, Graphics, Rectangle, Sprite, Texture } from '../pixi.mjs';

/**
 * @module imageCropController
 */

/**
 * Screens on which the crop dialog fills the whole screen: phones held upright
 * (narrow) or on their side (short).
 * @type {string}
 */
export const FULL_SCREEN_QUERY = '(max-width: 600px), (max-height: 480px)';

/**
 * Modal, single-use crop selector. Shown when the user's requested component
 * dimensions don't match the source image aspect ratio. The selection
 * rectangle is fixed in size (aspect ratio matches the target); the user pans,
 * zooms and rotates the image behind it to choose the region. Rotation is a
 * slider of -45 to 45 degrees in 1 degree steps, plus buttons that turn the
 * image a quarter turn either way.
 *
 * Load lazily via dynamic import — the module is only fetched when a crop is
 * actually needed.
 *
 * @class ImageCropController
 */
export class ImageCropController {
  /**
   * Cancels the dialog that show() put up, or does nothing if there is none.
   * @type {function(): void}
   */
  #cancel = () => {};

  /**
   * Takes the dialog down straight away, as a cancel, and frees what it holds.
   * For a caller abandoning the crop, such as the editor being reset. Just
   * removing the dialog fires no close event, which would leave its PixiJS
   * application, and that application's WebGL context, running. A no-op once
   * the dialog has gone.
   */
  cancel() {
    this.#cancel();
  }

  /**
   * @param {Texture} sourceTexture
   * @param {number} targetW  Target pixel width for the resulting texture.
   * @param {number} targetH  Target pixel height for the resulting texture.
   * @returns {Promise<?Texture>}  Cropped sub-texture, or null on cancel.
   */
  show(sourceTexture, targetW, targetH) {
    return new Promise((resolve) => {
      const dialog = document.createElement('dialog');
      dialog.id = 'editorCropDialog';
      // On a phone, upright or on its side, the dialog fills the screen so the
      // image gets all the room there is.
      const fullScreen = !!window.matchMedia?.(FULL_SCREEN_QUERY).matches;
      dialog.className = fullScreen
        ? 'no-padding surface-container-high max'
        : 'no-padding border surface-container-high small-round';

      // Touch screens have no keyboard or wheel to mention, and the shorter text
      // leaves more of a phone's height for the image.
      const instructions = window.matchMedia?.('(pointer: coarse)').matches
        ? 'Drag to move the image and pinch to zoom. Use the slider and buttons to rotate. '
          + 'The highlighted region will be used.'
        : 'Drag to move the image, or use the arrow keys to move the highlighted region. '
          + 'Scroll, pinch or press + and - to zoom. Use the slider and buttons to rotate. '
          + 'The highlighted region will be used.';

      // Size the crop viewport to a reasonable fraction of the viewport, or, full
      // screen, to its whole width less the content's 0.5rem padding either side.
      const contentPadding = 16;
      const viewportW = fullScreen
        ? Math.max(160, window.innerWidth - contentPadding)
        : Math.min(720, Math.max(320, Math.floor(window.innerWidth * 0.7)));

      const headerRound = fullScreen ? 'no-round' : 'top-round small-round';
      dialog.innerHTML = `
        <div>
          <header class="fill ${headerRound} small-padding right-padding"
            style="min-block-size: 3.2rem;">
            <nav>
              <h6 class="max">Select Region</h6>
              <button class="circle medium transparent" id="editorCropDialogClose">
                <i class="medium bold">close</i>
              </button>
            </nav>
          </header>
          <div style="padding: 0.5rem;">
            <p class="extra-text no-margin" id="editorCropDialogInstructions"
              style="max-inline-size: ${viewportW}px;"></p>
            <div id="editorCropCanvasHost" style="margin-top: 0.5rem; width: ${viewportW}px;
              height: 0; touch-action: none; overflow: hidden;"></div>
            <div id="editorCropRotate" style="width: ${viewportW}px; margin-top: 0.5rem;">
              <nav class="no-margin">
                <label class="slider" style="flex: 1;">
                  <input type="range" id="editorCropAngle" min="-45" max="45" step="1" value="0"
                    aria-label="Straighten, in degrees">
                  <span></span>
                </label>
                <span class="extra-text" id="editorCropAngleValue"
                  style="min-inline-size: 3.5rem; text-align: end;">0°</span>
              </nav>
              <nav class="no-margin center-align">
                <button class="border small-round extra extra-text" id="editorCropRotateLeft"
                  aria-label="Rotate 90 degrees left">
                  <i class="large">rotate_left</i><span>90°</span>
                </button>
                <button class="border small-round extra extra-text" id="editorCropRotateReset"
                  aria-label="Reset rotation">
                  <span>Reset</span>
                </button>
                <button class="border small-round extra extra-text" id="editorCropRotateRight"
                  aria-label="Rotate 90 degrees right">
                  <i class="large">rotate_right</i><span>90°</span>
                </button>
              </nav>
            </div>
          </div>
          <hr>
          <nav class="no-padding no-space no-margin">
            <button class="no-round max extra-text left-button primary-text" id="editorCropDialogConfirm"><span>Confirm</span></button>
            <button class="no-round max extra-text right-button error" id="editorCropDialogCancel"><span>Cancel</span></button>
          </nav>
        </div>
      `;
      dialog.querySelector('#editorCropDialogInstructions').textContent = instructions;
      document.body.appendChild(dialog);

      // The dialog is laid out (though hidden) once attached, so the space its
      // header, text and buttons take can be measured with the canvas host still
      // empty. The image gets what is left of the dialog's 80% maximum height,
      // or of the whole screen. A full-screen dialog is always the screen's
      // height, so its content is measured instead, plus any border.
      const dialogChrome = dialog.firstElementChild.offsetHeight
        + (dialog.offsetHeight - dialog.clientHeight);
      const viewportH = fullScreen
        ? Math.max(160, window.innerHeight - dialogChrome)
        : Math.min(540, Math.max(160, Math.floor(window.innerHeight * 0.8) - dialogChrome));
      const host = dialog.querySelector('#editorCropCanvasHost');
      host.style.height = `${viewportH}px`;
      const angleInput = dialog.querySelector('#editorCropAngle');

      // eslint-disable-next-line no-undef
      const closeDialog = () => ui('#editorCropDialog');

      const app = new Application();
      let disposed = false;
      let opened = false;
      let closing = false;
      let cleanup = () => {};
      // Moves or zooms the image for a key, once the image is ready. Returns
      // whether the key was one of its own.
      let handleImageKey = () => false;
      // Anything that closes the dialog without choosing (Escape, a click on the
      // overlay) is a cancel.
      let outcome = null;

      // Keys are taken at window, ahead of the layout's own handler there, for
      // as long as the dialog is up. Nothing needs focusing first, and nothing
      // typed while the dialog is open (arrow keys, Delete, Ctrl+Z...) reaches
      // the layout behind it. Escape passes on: it closes the dialog. Stopping
      // the event leaves its default action alone, so Tab, and Enter or Space
      // on a button, still work.
      const onWindowKeyDown = (e) => {
        // EditorController.reset() can remove the dialog outright, which fires
        // no close event; keys must not stay captured after that.
        if (!dialog.isConnected) {
          window.removeEventListener('keydown', onWindowKeyDown, true);
          return;
        }
        if (e.key === 'Escape') return;
        // The angle slider keeps its own arrow keys, for 1 degree steps.
        if (e.target !== angleInput && handleImageKey(e)) e.preventDefault();
        e.stopPropagation();
      };
      window.addEventListener('keydown', onWindowKeyDown, true);

      const settle = () => {
        if (disposed) return;
        disposed = true;
        window.removeEventListener('keydown', onWindowKeyDown, true);
        cleanup();
        try { app.destroy({ removeView: true }, { children: true }); } catch (_e) { /* ignore */ }
        // Still open only when cancel() took it down. BeerCSS clears the overlay
        // it put just before the dialog only when it closes the dialog itself,
        // so it would be left covering the page.
        if (dialog.open) {
          const overlay = dialog.previousElementSibling;
          if (overlay?.classList.contains('overlay')) overlay.remove();
          dialog.close();
        }
        dialog.remove();
        resolve(outcome);
      };

      // Resolved only once the dialog has closed. BeerCSS closes it on the next
      // animation frame and finds its overlay as the dialog's previous sibling;
      // a caller that cancels out of the editor removes this dialog (see
      // EditorController.reset()), and doing that first strands the overlay.
      // Registered before the dialog opens so that BeerCSS closing it on its own
      // also settles, rather than leaving the caller waiting on a closed dialog.
      dialog.addEventListener('close', settle, { once: true });
      // Even a crop already chosen, but still waiting on BeerCSS to close.
      this.#cancel = () => {
        outcome = null;
        settle();
      };

      const finish = (result) => {
        if (disposed || closing) return;
        outcome = result;
        if (!opened) {
          settle();
          return;
        }
        // ui() toggles, so a second call while the first close is pending would
        // reopen the dialog.
        closing = true;
        closeDialog();
      };

      // The X does what Cancel does.
      dialog.querySelector('#editorCropDialogClose').addEventListener('click', () => finish(null));

      app.init({ width: viewportW, height: viewportH, backgroundAlpha: 0, antialias: true })
        .then(() => {
          if (disposed) {
            try { app.destroy({ removeView: true }, { children: true }); } catch (_e) { /* ignore */ }
            return;
          }
          host.appendChild(app.canvas);

          const stage = app.stage;
          const imageLayer = new Container();
          stage.addChild(imageLayer);

          const sprite = new Sprite(sourceTexture);
          imageLayer.addChild(sprite);

          // Fixed selection rectangle centered in the viewport, sized so
          // aspect matches target and it fits comfortably inside the viewport.
          const targetAspect = targetW / targetH;
          const viewportAspect = viewportW / viewportH;
          const selMargin = 24;
          let selW;
          let selH;
          if (targetAspect >= viewportAspect) {
            selW = viewportW - selMargin * 2;
            selH = selW / targetAspect;
          } else {
            selH = viewportH - selMargin * 2;
            selW = selH * targetAspect;
          }
          const selX = (viewportW - selW) / 2;
          const selY = (viewportH - selH) / 2;
          const selCX = selX + selW / 2;
          const selCY = selY + selH / 2;

          // Rotation turns the image layer about the selection's centre. The
          // sprite is placed, panned, zoomed and clamped in the layer's own
          // frame, where the image is upright and the selection is turned the
          // other way. With no rotation that frame is the viewport's.
          imageLayer.position.set(selCX, selCY);
          imageLayer.pivot.set(selCX, selCY);
          let quarterTurns = 0;
          let fineAngle = 0;
          let cos = 1;
          let sin = 0;
          // Half the size of the upright box around the turned selection, in
          // the layer's frame. The image, also upright there, covers the
          // selection exactly when it covers this box.
          let halfW = selW / 2;
          let halfH = selH / 2;
          let minScale = 1;
          let maxScale = 1;
          const updateBounds = () => {
            halfW = (selW / 2) * Math.abs(cos) + (selH / 2) * Math.abs(sin);
            halfH = (selW / 2) * Math.abs(sin) + (selH / 2) * Math.abs(cos);
            // Minimum sprite scale keeps the selection covered by the image.
            minScale = Math.max(
              (halfW * 2) / sourceTexture.width,
              (halfH * 2) / sourceTexture.height,
            );
            // At scale s the selection covers selW/s x selH/s source pixels, so
            // capping s at the selection's shorter side keeps both at least one
            // pixel; any further and the crop could not keep the selection's shape.
            maxScale = Math.max(minScale, Math.min(Math.max(minScale * 20, 1), selW, selH));
          };
          updateBounds();
          // A viewport point, or a move across the viewport, in the layer's frame.
          const toLayerDelta = (dx, dy) => ({ x: dx * cos + dy * sin, y: dy * cos - dx * sin });
          const toLayer = (x, y) => {
            const d = toLayerDelta(x - selCX, y - selCY);
            return { x: selCX + d.x, y: selCY + d.y };
          };

          let scale = minScale;
          sprite.scale.set(scale);
          // Center the image over the selection initially.
          sprite.x = selCX - (sourceTexture.width * scale) / 2;
          sprite.y = selCY - (sourceTexture.height * scale) / 2;

          const clampSprite = () => {
            const w = sourceTexture.width * sprite.scale.x;
            const h = sourceTexture.height * sprite.scale.y;
            const minX = selCX + halfW - w;
            const minY = selCY + halfH - h;
            const maxX = selCX - halfW;
            const maxY = selCY - halfH;
            sprite.x = Math.min(maxX, Math.max(minX, sprite.x));
            sprite.y = Math.min(maxY, Math.max(minY, sprite.y));
          };
          clampSprite();

          const overlay = new Graphics();
          const drawOverlay = () => {
            overlay.clear();
            overlay.rect(0, 0, viewportW, viewportH).fill({ color: 0x000000, alpha: 0.55 });
            overlay.rect(selX, selY, selW, selH).cut();
            overlay.rect(selX, selY, selW, selH).stroke({ color: 0xffffff, width: 2 });
          };
          drawOverlay();
          stage.addChild(overlay);

          // Interaction: pan
          let dragging = false;
          let lastX = 0;
          let lastY = 0;
          const onDown = (e) => {
            dragging = true;
            lastX = e.clientX;
            lastY = e.clientY;
            app.canvas.setPointerCapture?.(e.pointerId);
          };
          const onMove = (e) => {
            if (!dragging) return;
            const d = toLayerDelta(e.clientX - lastX, e.clientY - lastY);
            sprite.x += d.x;
            sprite.y += d.y;
            lastX = e.clientX;
            lastY = e.clientY;
            clampSprite();
          };
          const onUp = (e) => {
            dragging = false;
            app.canvas.releasePointerCapture?.(e.pointerId);
          };
          app.canvas.addEventListener('pointerdown', onDown);
          app.canvas.addEventListener('pointermove', onMove);
          app.canvas.addEventListener('pointerup', onUp);
          app.canvas.addEventListener('pointercancel', onUp);
          app.canvas.addEventListener('pointerleave', onUp);

          // Zooms by the given factor, keeping the image point under (vx, vy) in
          // the viewport where it is.
          const zoomAt = (vx, vy, factor) => {
            const { x: cx, y: cy } = toLayer(vx, vy);
            const imgX = (cx - sprite.x) / sprite.scale.x;
            const imgY = (cy - sprite.y) / sprite.scale.y;
            scale = Math.min(maxScale, Math.max(minScale, sprite.scale.x * factor));
            sprite.scale.set(scale);
            sprite.x = cx - imgX * scale;
            sprite.y = cy - imgY * scale;
            clampSprite();
          };

          // Interaction: rotate. Turning keeps the image point at the
          // selection's centre where it is, and keeps the zoom the same amount
          // past the least that covers the selection, so the image zooms in as
          // it tilts and back out as it straightens.
          const angleValue = dialog.querySelector('#editorCropAngleValue');
          const setRotation = (turns, degrees) => {
            const zoom = sprite.scale.x / minScale;
            quarterTurns = ((turns % 4) + 4) % 4;
            fineAngle = Math.max(-45, Math.min(45, Math.round(degrees)));
            const radians = ((quarterTurns * 90 + fineAngle) * Math.PI) / 180;
            // Exact at quarter turns, where cos or sin would otherwise be ~1e-16.
            cos = Math.abs(Math.cos(radians)) < 1e-12 ? 0 : Math.cos(radians);
            sin = Math.abs(Math.sin(radians)) < 1e-12 ? 0 : Math.sin(radians);
            imageLayer.rotation = radians;
            updateBounds();
            const target = Math.min(maxScale, Math.max(minScale, minScale * zoom));
            zoomAt(selCX, selCY, target / sprite.scale.x);
            angleInput.value = String(fineAngle);
            angleValue.textContent = `${fineAngle > 0 ? '+' : ''}${fineAngle}°`;
          };
          const onAngleInput = () => setRotation(quarterTurns, Number(angleInput.value));
          angleInput.addEventListener('input', onAngleInput);
          dialog.querySelector('#editorCropRotateLeft')
            .addEventListener('click', () => setRotation(quarterTurns - 1, fineAngle));
          dialog.querySelector('#editorCropRotateRight')
            .addEventListener('click', () => setRotation(quarterTurns + 1, fineAngle));
          dialog.querySelector('#editorCropRotateReset')
            .addEventListener('click', () => setRotation(0, 0));

          // Interaction: zoom (wheel)
          const onWheel = (e) => {
            e.preventDefault();
            const rect = app.canvas.getBoundingClientRect();
            zoomAt(e.clientX - rect.left, e.clientY - rect.top, e.deltaY < 0 ? 1.1 : 1 / 1.1);
          };
          app.canvas.addEventListener('wheel', onWheel, { passive: false });

          // Interaction: keyboard. Arrow keys move the selection over the image
          // (so the image itself moves the opposite way), and + and - zoom about
          // the selection's centre, wherever focus is in the dialog (see
          // onWindowKeyDown). The canvas still takes focus when the dialog
          // opens, for screen readers and so that Enter does not land on the X.
          app.canvas.tabIndex = 0;
          app.canvas.setAttribute('autofocus', '');
          app.canvas.setAttribute('aria-label', 'Image to crop. Use the arrow keys to move '
            + 'the selection, and plus and minus to zoom.');
          handleImageKey = (e) => {
            const step = e.shiftKey ? 40 : 10;
            // How far the image moves across the viewport.
            let dx = 0;
            let dy = 0;
            switch (e.key) {
              case 'ArrowLeft':
                dx = step;
                break;
              case 'ArrowRight':
                dx = -step;
                break;
              case 'ArrowUp':
                dy = step;
                break;
              case 'ArrowDown':
                dy = -step;
                break;
              case '+':
              case '=':
                zoomAt(selCX, selCY, 1.1);
                break;
              case '-':
              case '_':
                zoomAt(selCX, selCY, 1 / 1.1);
                break;
              default:
                return false;
            }
            const d = toLayerDelta(dx, dy);
            sprite.x += d.x;
            sprite.y += d.y;
            clampSprite();
            return true;
          };

          // Pinch-to-zoom (two-pointer)
          // The image point under the fingers when the pinch starts stays under
          // the point between them, so a pinch zooms about the fingers and pans
          // with them, as the wheel zooms about the cursor.
          const activePointers = new Map();
          let pinchStartDist = 0;
          let pinchStartScale = 1;
          let pinchAnchor = null;
          const pinchMidpoint = (pts) => {
            const rect = app.canvas.getBoundingClientRect();
            return toLayer(
              (pts[0].x + pts[1].x) / 2 - rect.left,
              (pts[0].y + pts[1].y) / 2 - rect.top,
            );
          };
          const pinchDown = (e) => {
            activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (activePointers.size === 2) {
              const pts = [...activePointers.values()];
              pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
              pinchStartScale = sprite.scale.x;
              const mid = pinchMidpoint(pts);
              pinchAnchor = {
                x: (mid.x - sprite.x) / sprite.scale.x,
                y: (mid.y - sprite.y) / sprite.scale.y,
              };
              dragging = false;
            }
          };
          const pinchMove = (e) => {
            if (!activePointers.has(e.pointerId)) return;
            activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
            if (activePointers.size === 2 && pinchStartDist > 0) {
              const pts = [...activePointers.values()];
              const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
              const mid = pinchMidpoint(pts);
              scale = Math.min(maxScale, Math.max(minScale, pinchStartScale * (dist / pinchStartDist)));
              sprite.scale.set(scale);
              sprite.x = mid.x - pinchAnchor.x * scale;
              sprite.y = mid.y - pinchAnchor.y * scale;
              clampSprite();
            }
          };
          const pinchUp = (e) => {
            activePointers.delete(e.pointerId);
            if (activePointers.size < 2) pinchStartDist = 0;
          };
          app.canvas.addEventListener('pointerdown', pinchDown);
          app.canvas.addEventListener('pointermove', pinchMove);
          app.canvas.addEventListener('pointerup', pinchUp);
          app.canvas.addEventListener('pointercancel', pinchUp);

          cleanup = () => {
            app.canvas.removeEventListener('pointerdown', onDown);
            app.canvas.removeEventListener('pointermove', onMove);
            app.canvas.removeEventListener('pointerup', onUp);
            app.canvas.removeEventListener('pointercancel', onUp);
            app.canvas.removeEventListener('pointerleave', onUp);
            app.canvas.removeEventListener('wheel', onWheel);
            app.canvas.removeEventListener('pointerdown', pinchDown);
            app.canvas.removeEventListener('pointermove', pinchMove);
            app.canvas.removeEventListener('pointerup', pinchUp);
            app.canvas.removeEventListener('pointercancel', pinchUp);
            angleInput.removeEventListener('input', onAngleInput);
          };

          // A turned selection is no sub-region of the source, so it is drawn
          // onto a canvas of its own, turned as it shows in the viewport. A 2D
          // canvas rather than this dialog's renderer, which is destroyed on
          // close. Its longer side is capped, as iOS refuses very large canvases.
          // The canvas is returned as is: see renderRotatedTexture() for why it
          // cannot back the texture.
          const MAX_ROTATED_SIDE = 4096;
          const renderRotated = () => {
            const s = sprite.scale.x;
            // The source point at the selection's centre, and the selection's
            // size, in source pixels.
            const u = (selCX - sprite.x) / s;
            const v = (selCY - sprite.y) / s;
            const w = selW / s;
            const h = selH / s;
            const fit = Math.min(1, MAX_ROTATED_SIDE / Math.max(w, h));
            const outW = Math.max(1, Math.round(w * fit));
            const outH = Math.max(1, Math.round(h * fit));
            const canvas = document.createElement('canvas');
            canvas.width = outW;
            canvas.height = outH;
            const ctx = canvas.getContext('2d');
            ctx.imageSmoothingQuality = 'high';
            ctx.scale(outW / w, outH / h);
            ctx.translate(w / 2, h / 2);
            ctx.rotate(imageLayer.rotation);
            ctx.translate(-u, -v);
            const { frame } = sourceTexture;
            const { width: imageW, height: imageH } = sourceTexture;
            // The source's own region, drawn at the image's size at its origin.
            ctx.drawImage(
              sourceTexture.source.resource,
              frame.x,
              frame.y,
              frame.width,
              frame.height,
              0,
              0,
              imageW,
              imageH,
            );
            return canvas;
          };

          // PixiJS treats a canvas-backed texture as a screen: extracting one,
          // which saving or downloading the MOC does, reads the main canvas
          // instead. An ImageBitmap-backed texture is extracted from its own
          // pixels, the same as one from an uploaded image.
          const renderRotatedTexture = async () => {
            const bitmap = await createImageBitmap(renderRotated());
            return Texture.from(bitmap);
          };

          dialog.querySelector('#editorCropDialogConfirm').addEventListener('click', () => {
            if (quarterTurns !== 0 || fineAngle !== 0) {
              renderRotatedTexture().then((texture) => {
                // Cancelled, reset or already confirmed while it was rendering.
                if (disposed || closing) {
                  texture.destroy(true);
                  return;
                }
                finish(texture);
              }).catch((err) => {
                // The dialog stays open, so the user can try again or cancel.
                console.error('Failed to render the rotated crop:', err);
              });
              return;
            }
            const cropX = (selX - sprite.x) / sprite.scale.x;
            const cropY = (selY - sprite.y) / sprite.scale.y;
            const cropW = selW / sprite.scale.x;
            const cropH = selH / sprite.scale.y;

            // Width and height only ever change together, so the frame keeps
            // the selection's aspect ratio. A side under one source pixel (only
            // possible for an image far narrower than the selection) grows
            // both; a frame larger than the image (rounding) shrinks both.
            const grow = Math.max(1, 1 / cropW, 1 / cropH);
            const shrink = Math.min(
              1,
              sourceTexture.width / (cropW * grow),
              sourceTexture.height / (cropH * grow),
            );
            const w = cropW * grow * shrink;
            const h = cropH * grow * shrink;
            // Moved, never resized, to stay inside the image.
            const x = Math.max(0, Math.min(sourceTexture.width - w, cropX));
            const y = Math.max(0, Math.min(sourceTexture.height - h, cropY));

            const cropped = new Texture({
              source: sourceTexture.source,
              frame: new Rectangle(x, y, w, h)
            });
            finish(cropped);
          });
          dialog.querySelector('#editorCropDialogCancel').addEventListener('click', () => finish(null));

          opened = true;
          // eslint-disable-next-line no-undef
          ui('#editorCropDialog');
        })
        .catch((err) => {
          console.error('Failed to init crop viewport:', err);
          finish(null);
        });
    });
  }
}
