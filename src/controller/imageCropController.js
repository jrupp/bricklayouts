/*!
 * Copyright (c) 2026 BrickLayouts. All rights reserved.
 */

import { Application, Container, Graphics, Rectangle, Sprite, Texture } from '../pixi.mjs';

/**
 * @module imageCropController
 */

/**
 * Modal, single-use crop selector. Shown when the user's requested component
 * dimensions don't match the source image aspect ratio. The selection
 * rectangle is fixed in size (aspect ratio matches the target); the user pans
 * and zooms the image behind it to choose the region.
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
      dialog.className = 'no-padding border surface-container-high small-round';

      // Touch screens have no keyboard or wheel to mention, and the shorter text
      // leaves more of a phone's height for the image.
      const instructions = window.matchMedia?.('(pointer: coarse)').matches
        ? 'Drag to move the image and pinch to zoom. The highlighted region will be used.'
        : 'Drag to move the image, or use the arrow keys to move the highlighted region. '
          + 'Scroll, pinch or press + and - to zoom. The highlighted region will be used.';

      // Size the crop viewport to a reasonable fraction of the viewport.
      const viewportW = Math.min(720, Math.max(320, Math.floor(window.innerWidth * 0.7)));

      dialog.innerHTML = `
        <div>
          <header class="fill top-round small-round small-padding right-padding" style="min-block-size: 3.2rem;">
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
      // empty. The image gets what is left of the dialog's 80% maximum height.
      const dialogChrome = dialog.offsetHeight;
      const viewportH = Math.min(
        540,
        Math.max(160, Math.floor(window.innerHeight * 0.8) - dialogChrome),
      );
      const host = dialog.querySelector('#editorCropCanvasHost');
      host.style.height = `${viewportH}px`;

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
        if (handleImageKey(e)) e.preventDefault();
        e.stopPropagation();
      };
      window.addEventListener('keydown', onWindowKeyDown, true);

      const settle = () => {
        if (disposed) return;
        disposed = true;
        window.removeEventListener('keydown', onWindowKeyDown, true);
        cleanup();
        try { app.destroy({ removeView: true }, { children: true }); } catch (_e) { /* ignore */ }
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

          // Minimum sprite scale keeps the selection covered by the image.
          const minScale = Math.max(selW / sourceTexture.width, selH / sourceTexture.height);
          // At scale s the selection covers selW/s x selH/s source pixels, so
          // capping s at the selection's shorter side keeps both at least one
          // pixel; any further and the crop could not keep the selection's shape.
          const maxScale = Math.max(minScale, Math.min(Math.max(minScale * 20, 1), selW, selH));
          let scale = minScale;
          sprite.scale.set(scale);
          // Center the image over the selection initially.
          sprite.x = selX + selW / 2 - (sourceTexture.width * scale) / 2;
          sprite.y = selY + selH / 2 - (sourceTexture.height * scale) / 2;

          const clampSprite = () => {
            const w = sourceTexture.width * sprite.scale.x;
            const h = sourceTexture.height * sprite.scale.y;
            const minX = selX + selW - w;
            const minY = selY + selH - h;
            const maxX = selX;
            const maxY = selY;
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
            sprite.x += e.clientX - lastX;
            sprite.y += e.clientY - lastY;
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

          // Zooms by the given factor, keeping the image point under (cx, cy) in
          // the viewport where it is.
          const zoomAt = (cx, cy, factor) => {
            const imgX = (cx - sprite.x) / sprite.scale.x;
            const imgY = (cy - sprite.y) / sprite.scale.y;
            scale = Math.min(maxScale, Math.max(minScale, sprite.scale.x * factor));
            sprite.scale.set(scale);
            sprite.x = cx - imgX * scale;
            sprite.y = cy - imgY * scale;
            clampSprite();
          };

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
            switch (e.key) {
              case 'ArrowLeft':
                sprite.x += step;
                break;
              case 'ArrowRight':
                sprite.x -= step;
                break;
              case 'ArrowUp':
                sprite.y += step;
                break;
              case 'ArrowDown':
                sprite.y -= step;
                break;
              case '+':
              case '=':
                zoomAt(selX + selW / 2, selY + selH / 2, 1.1);
                break;
              case '-':
              case '_':
                zoomAt(selX + selW / 2, selY + selH / 2, 1 / 1.1);
                break;
              default:
                return false;
            }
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
            return {
              x: (pts[0].x + pts[1].x) / 2 - rect.left,
              y: (pts[0].y + pts[1].y) / 2 - rect.top,
            };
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
          };

          dialog.querySelector('#editorCropDialogConfirm').addEventListener('click', () => {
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
