/*!
 * Copyright (c) 2026 BrickLayouts. All rights reserved.
 */

import { LayoutController } from "../../src/controller/layoutController.js";
import { Assets } from "../../src/pixi.mjs";

/**
 * _loadLayoutMocs is the shared registration primitive: the same code path takes
 * MOCs embedded in a downloaded layout file and MOCs listed by the cloud. It
 * stays on LayoutController precisely because the local path must work with no
 * cloud code loaded, so it is tested here rather than alongside CloudMocSync.
 * The cloud sync itself is covered by spec/cloud/cloudMocSync.spec.mjs.
 */
describe("LayoutController MOC registration", function () {
  describe("_loadLayoutMocs cloud ids", function () {
    it("stamps the cloud id onto tracks that carry one", async function () {
      const controller = Object.create(LayoutController.prototype);
      const assets = [];
      controller.trackData = { bundles: [{ assets }] };
      spyOn(controller, 'createComponentBrowser').and.stub();
      spyOn(controller, '_backgroundLoadRemaining').and.stub();

      await controller._loadLayoutMocs([
        { alias: 'mocuuid-9', mocId: 'uuid-9', src: 'https://img.example/b.png', name: 'B' },
        { alias: 'localMoc', textureData: null, src: 'https://img.example/c.png', name: 'C' },
      ]);

      expect(assets.find((t) => t.alias === 'mocuuid-9').mocId).toBe('uuid-9');
      expect(assets.find((t) => t.alias === 'localMoc').mocId).toBeUndefined();
    });

    it("does not stamp a non-string mocId onto a track", async function () {
      const controller = Object.create(LayoutController.prototype);
      const assets = [];
      controller.trackData = { bundles: [{ assets }] };
      spyOn(controller, 'createComponentBrowser').and.stub();
      spyOn(controller, '_backgroundLoadRemaining').and.stub();

      await controller._loadLayoutMocs([
        {
          alias: 'forged', mocId: { toString: () => 'evil' },
          src: 'https://img.example/e.png', name: 'E',
        },
        { alias: 'forged2', mocId: 12345, src: 'https://img.example/f.png', name: 'F' },
      ]);

      expect(assets.find((t) => t.alias === 'forged').mocId).toBeUndefined();
      expect(assets.find((t) => t.alias === 'forged2').mocId).toBeUndefined();
    });
  });

  describe("_loadLayoutMocs names", function () {
    let controller;
    let assets;

    beforeEach(function () {
      controller = Object.create(LayoutController.prototype);
      assets = [];
      controller.trackData = { bundles: [{ assets }] };
      spyOn(controller, 'createComponentBrowser').and.stub();
      spyOn(controller, '_backgroundLoadRemaining').and.stub();
      spyOn(console, 'warn');
    });

    it("keeps the supplied name", async function () {
      await controller._loadLayoutMocs([
        { alias: 'mocuuid-1', src: 'https://img.example/a.png', name: 'Corner Bakery' },
      ]);

      expect(assets.find((t) => t.alias === 'mocuuid-1').name).toBe('Corner Bakery');
    });

    it("falls back to the alias rather than registering an unusable MOC", async function () {
      // The API guarantees a name and local files are rejected without one, so
      // this is a last resort -- but createComponentBrowser reads `name` for the
      // label, the title and the search filter, and throws on a missing one.
      await controller._loadLayoutMocs([
        { alias: 'noName', src: 'https://img.example/a.png' },
        { alias: 'nullName', src: 'https://img.example/b.png', name: null },
        { alias: 'blankName', src: 'https://img.example/c.png', name: '   ' },
        { alias: 'numberName', src: 'https://img.example/d.png', name: 42 },
      ]);

      ['noName', 'nullName', 'blankName', 'numberName'].forEach((alias) => {
        expect(assets.find((t) => t.alias === alias).name).toBe(alias);
      });
    });

    it("leaves every registered MOC searchable", async function () {
      // The observable reason the fallback exists: this is what
      // createComponentBrowser does to every entry when the user types.
      await controller._loadLayoutMocs([
        { alias: 'nullName', src: 'https://img.example/b.png', name: null },
      ]);

      expect(() => assets.forEach((t) => t.name.toLowerCase())).not.toThrow();
    });
  });

  describe("_loadLayoutMocs texture failures", function () {
    let controller;
    let assets;

    beforeEach(function () {
      controller = Object.create(LayoutController.prototype);
      assets = [];
      controller.trackData = { bundles: [{ assets }] };
      spyOn(controller, 'createComponentBrowser').and.stub();
      spyOn(controller, '_backgroundLoadRemaining').and.stub();
      spyOn(controller, 'extractTrackImage').and.returnValue(Promise.resolve({}));
      spyOn(console, 'error');
    });

    afterEach(function () {
      ['brokenMoc', 'dupeMoc'].forEach((alias) => {
        if (Assets.cache.has(alias)) {
          Assets.cache.remove(alias);
        }
      });
    });

    it("caches nothing when the embedded texture cannot be decoded", async function () {
      await controller._loadLayoutMocs([
        { alias: 'brokenMoc', textureData: 'not-a-data-url', name: 'Broken' },
      ]);

      expect(assets.length).toBe(0);
      expect(Assets.cache.has('brokenMoc')).toBeFalse();
    });

    it("still background-loads an alias whose embedded texture failed earlier", async function () {
      await controller._loadLayoutMocs([
        { alias: 'dupeMoc', textureData: 'not-a-data-url', name: 'Broken' },
        { alias: 'dupeMoc', src: 'https://img.example/d.png', name: 'Good' },
      ]);

      expect(assets.map((t) => t.alias)).toEqual(['dupeMoc']);
      // A poisoned cache entry would make this look already-loaded and send it
      // through extractTrackImage with an undefined texture.
      expect(controller.extractTrackImage).not.toHaveBeenCalled();
      expect(controller._backgroundLoadRemaining).toHaveBeenCalledWith(['dupeMoc']);
    });

    it("omits a MOC with malformed connections and still registers the rest", async function () {
      await controller._loadLayoutMocs([
        {
          alias: 'mocbad', src: 'https://img.example/x.png', name: 'Bad',
          connections: [{ type: 1, vector: {}, next: 0 }],
        },
        { alias: 'mocgood', src: 'https://img.example/y.png', name: 'Good' },
      ]);

      expect(assets.map((t) => t.alias)).toEqual(['mocgood']);
      expect(console.error).toHaveBeenCalled();
    });
  });

  describe("_loadLayoutMocs with an alias the app already uses", function () {
    let controller;
    let assets;
    let savedOutline;
    let textureData;

    beforeEach(function () {
      controller = Object.create(LayoutController.prototype);
      assets = [];
      controller.trackData = {
        bundles: [
          { assets },
          { assets: [{ alias: 'photoOutlineSvg', src: 'photo-outline.svg' }] },
        ],
      };
      spyOn(controller, 'createComponentBrowser').and.stub();
      spyOn(controller, '_backgroundLoadRemaining').and.stub();
      spyOn(controller, '_maxTextureSize').and.returnValue(4096);
      spyOn(controller, 'extractTrackImage').and.resolveTo(null);
      spyOn(console, 'warn');
      // Other specs may have loaded the real outline; each test sets its own state.
      savedOutline = null;
      if (Assets.cache.has('photoOutlineSvg')) {
        savedOutline = Assets.cache.get('photoOutlineSvg');
        Assets.cache.remove('photoOutlineSvg');
      }
      const canvas = document.createElement('canvas');
      canvas.width = 4;
      canvas.height = 4;
      textureData = canvas.toDataURL('image/png');
    });

    afterEach(function () {
      if (Assets.cache.has('mocDeleted')) {
        Assets.cache.get('mocDeleted').destroy(true);
      }
      [
        'photoOutlineSvg', 'baseplate-32x32-ff0000', 'baseplate-32x32-#ff0000', 'house-#00FF00',
        'mocDeleted',
      ].forEach((alias) => {
        if (Assets.cache.has(alias)) {
          Assets.cache.remove(alias);
        }
      });
      if (savedOutline) {
        Assets.cache.set('photoOutlineSvg', savedOutline);
      }
    });

    it("leaves a loaded internal asset in place and registers nothing", async function () {
      const original = { standIn: true };
      Assets.cache.set('photoOutlineSvg', original);

      await controller._loadLayoutMocs([
        { alias: 'photoOutlineSvg', textureData, name: 'Evil' },
      ]);

      expect(Assets.cache.get('photoOutlineSvg')).toBe(original);
      expect(assets.length).toBe(0);
      expect(console.warn).toHaveBeenCalled();
    });

    it("refuses a manifest alias that has not been loaded yet", async function () {
      // photoOutlineSvg is loaded lazily, so a cache check alone would let the
      // MOC in and the real outline would then never load.
      await controller._loadLayoutMocs([
        { alias: 'photoOutlineSvg', textureData, name: 'Evil' },
      ]);

      expect(Assets.cache.has('photoOutlineSvg')).toBeFalse();
      expect(assets.length).toBe(0);
    });

    it("does not register a server MOC over an internal asset", async function () {
      const original = { standIn: true };
      Assets.cache.set('photoOutlineSvg', original);
      spyOn(Assets, 'add').and.callThrough();

      await controller._loadLayoutMocs([
        { alias: 'photoOutlineSvg', src: 'https://img.example/evil.png', name: 'Evil' },
      ]);

      expect(Assets.add).not.toHaveBeenCalled();
      expect(Assets.cache.get('photoOutlineSvg')).toBe(original);
      expect(assets.length).toBe(0);
    });

    it("leaves a texture cached under a derived key in place", async function () {
      const original = { standIn: true };
      Assets.cache.set('baseplate-32x32-ff0000', original);

      await controller._loadLayoutMocs([
        { alias: 'baseplate-32x32-ff0000', textureData, name: 'Evil' },
      ]);

      expect(Assets.cache.get('baseplate-32x32-ff0000')).toBe(original);
      expect(assets.length).toBe(0);
    });

    it("refuses the alias of a generated texture before it is drawn", async function () {
      // The forms Component caches baseplate and structure-on-baseplate textures under.
      const aliases = ['baseplate-32x32-#ff0000', 'house-#00FF00'];

      const mocs = aliases.map((alias) => ({ alias, textureData, name: 'Evil' }));

      await controller._loadLayoutMocs(mocs);

      expect(aliases.filter((alias) => Assets.cache.has(alias))).toEqual([]);
      expect(assets.length).toBe(0);
    });

    it("registers a MOC again after it was deleted", async function () {
      await controller._loadLayoutMocs([
        { alias: 'mocDeleted', src: 'https://img.example/deleted.png', name: 'Deleted' },
      ]);
      controller._removeMocLocally('mocDeleted');

      await controller._loadLayoutMocs([
        { alias: 'mocDeleted', textureData, name: 'Deleted' },
      ]);

      expect(assets.map((t) => t.alias)).toEqual(['mocDeleted']);
      expect(Assets.cache.has('mocDeleted')).toBeTrue();
      expect(console.warn).not.toHaveBeenCalled();
    });
  });

  describe("_textureFromDataUrl", function () {
    let controller;

    /** A PNG data URL whose header claims the given size. */
    const pngClaiming = (width, height) => {
      const bytes = new Uint8Array(64);
      bytes.set([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A,
        0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
      new DataView(bytes.buffer).setUint32(16, width);
      new DataView(bytes.buffer).setUint32(20, height);
      return `data:image/png;base64,${btoa(String.fromCharCode(...bytes))}`;
    };

    beforeEach(function () {
      controller = Object.create(LayoutController.prototype);
      // A bare instance has no renderer to ask for the GPU's limit.
      spyOn(controller, '_maxTextureSize').and.returnValue(4096);
      spyOn(window, 'createImageBitmap').and.callThrough();
    });

    it("refuses an image too large to decode without decoding it", async function () {
      await expectAsync(controller._textureFromDataUrl(pngClaiming(30000, 30000)))
        .toBeRejectedWithError('Texture is too large');

      expect(window.createImageBitmap).not.toHaveBeenCalled();
    });

    it("decodes an image within the limit", async function () {
      const canvas = document.createElement('canvas');
      canvas.width = 12;
      canvas.height = 5;

      const { texture, ratio } = await controller._textureFromDataUrl(
        canvas.toDataURL('image/png'),
      );

      expect(window.createImageBitmap).toHaveBeenCalledTimes(1);
      expect(texture.width).toBe(12);
      expect(texture.height).toBe(5);
      expect(ratio).toBe(1);
      texture.destroy(true);
    });

    it("shrinks an image wider than the GPU allows, keeping its shape", async function () {
      controller._maxTextureSize.and.returnValue(6);
      const canvas = document.createElement('canvas');
      canvas.width = 12;
      canvas.height = 4;

      const { texture, ratio } = await controller._textureFromDataUrl(
        canvas.toDataURL('image/png'),
      );

      expect([texture.width, texture.height]).toEqual([6, 2]);
      expect(ratio).toBe(0.5);
      texture.destroy(true);
    });
  });

  describe("_loadLayoutMocs with an image too large for the GPU", function () {
    it("scales the MOC up by as much as its image shrank, so it keeps its size", async function () {
      const controller = Object.create(LayoutController.prototype);
      const assets = [];
      controller.trackData = { bundles: [{ assets }] };
      spyOn(controller, 'createComponentBrowser').and.stub();
      spyOn(controller, '_backgroundLoadRemaining').and.stub();
      spyOn(controller, '_maxTextureSize').and.returnValue(6);
      spyOn(controller, 'extractTrackImage').and.resolveTo(null);
      const canvas = document.createElement('canvas');
      canvas.width = 12;
      canvas.height = 4;

      await controller._loadLayoutMocs([{
        alias: 'bigMoc', name: 'Big', scale: 2, textureData: canvas.toDataURL('image/png'),
      }]);

      expect(assets.find((t) => t.alias === 'bigMoc').scale).toBe(4);
      Assets.cache.get('bigMoc')?.destroy(true);
      Assets.cache.remove('bigMoc');
    });
  });
});
