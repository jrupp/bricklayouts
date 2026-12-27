/*!
 * Copyright (c) 2026 BrickLayouts. All rights reserved.
 */

import { LayoutController } from "../../src/controller/layoutController.js";
import { Assets } from "../../src/pixi.mjs";
import { Component } from "../../src/model/component.js";

/**
 * _loadLayoutMocs is the shared registration primitive: the same code path takes
 * MOCs embedded in a downloaded layout file and MOCs listed by the cloud. It
 * stays on LayoutController precisely because the local path must work with no
 * cloud code loaded, so it is tested here rather than alongside CloudMocSync.
 * The cloud sync itself is covered by spec/cloud/cloudMocSync.spec.mjs.
 */
describe("LayoutController MOC registration", function () {
  /**
   * Serve every https://img.example/ URL as a PNG of the given size, standing in
   * for the cloud image host. Other URLs, data URLs included, are fetched as usual.
   * @param {Number} [width=4]
   * @param {Number} [height=2]
   */
  async function serveImages(width = 4, height = 2) {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const blob = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/png'); });
    const realFetch = window.fetch.bind(window);
    spyOn(window, 'fetch').and.callFake((url, ...rest) => (
      String(url).startsWith('https://img.example/')
        ? Promise.resolve(new Response(blob, { headers: { 'Content-Type': 'image/png' } }))
        : realFetch(url, ...rest)));
  }

  /**
   * Drop the textures registered tracks left cached, so their aliases are free
   * for the next test.
   * @param {Array<{alias: String}>} assets
   */
  function uncache(assets) {
    assets.forEach(({ alias }) => {
      if (Assets.cache.has(alias)) {
        Assets.cache.get(alias).destroy?.(true);
        Assets.cache.remove(alias);
      }
    });
  }

  describe("_loadLayoutMocs cloud ids", function () {
    let controller;
    let assets;

    beforeEach(async function () {
      controller = Object.create(LayoutController.prototype);
      assets = [];
      controller.trackData = { bundles: [{ assets }] };
      spyOn(controller, 'createComponentBrowser').and.stub();
      spyOn(controller, '_maxTextureSize').and.returnValue(4096);
      spyOn(controller, 'extractTrackImage').and.resolveTo(new Image());
      await serveImages();
    });

    afterEach(function () {
      uncache(assets);
    });

    it("stamps the cloud id onto tracks that carry one", async function () {
      await controller._loadLayoutMocs([
        { alias: 'mocuuid-9', mocId: 'uuid-9', src: 'https://img.example/b.png', name: 'B' },
        { alias: 'localMoc', textureData: null, src: 'https://img.example/c.png', name: 'C' },
      ]);

      expect(assets.find((t) => t.alias === 'mocuuid-9').mocId).toBe('uuid-9');
      expect(assets.find((t) => t.alias === 'localMoc').mocId).toBeUndefined();
    });

    it("does not stamp a non-string mocId onto a track", async function () {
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

    beforeEach(async function () {
      controller = Object.create(LayoutController.prototype);
      assets = [];
      controller.trackData = { bundles: [{ assets }] };
      spyOn(controller, 'createComponentBrowser').and.stub();
      spyOn(controller, '_maxTextureSize').and.returnValue(4096);
      spyOn(controller, 'extractTrackImage').and.resolveTo(new Image());
      spyOn(console, 'warn');
      await serveImages();
    });

    afterEach(function () {
      uncache(assets);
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

    beforeEach(async function () {
      controller = Object.create(LayoutController.prototype);
      assets = [];
      controller.trackData = { bundles: [{ assets }] };
      spyOn(controller, 'createComponentBrowser').and.stub();
      spyOn(controller, '_maxTextureSize').and.returnValue(4096);
      spyOn(controller, 'extractTrackImage').and.returnValue(Promise.resolve({}));
      spyOn(console, 'error');
      await serveImages();
    });

    afterEach(function () {
      uncache([...assets, { alias: 'brokenMoc' }]);
    });

    it("caches nothing when the embedded texture cannot be decoded", async function () {
      await controller._loadLayoutMocs([
        { alias: 'brokenMoc', textureData: 'not-a-data-url', name: 'Broken' },
      ]);

      expect(assets.length).toBe(0);
      expect(Assets.cache.has('brokenMoc')).toBeFalse();
    });

    it("still registers an alias whose embedded texture failed earlier", async function () {
      await controller._loadLayoutMocs([
        { alias: 'dupeMoc', textureData: 'not-a-data-url', name: 'Broken' },
        { alias: 'dupeMoc', src: 'https://img.example/d.png', name: 'Good' },
      ]);

      expect(assets.map((t) => t.alias)).toEqual(['dupeMoc']);
      // A poisoned cache entry would have the reserved-alias check refuse the
      // second entry, or hand extractTrackImage an undefined texture.
      expect(Assets.cache.get('dupeMoc').width).toBe(4);
      expect(controller.extractTrackImage).toHaveBeenCalledTimes(1);
    });

    it("omits a cloud MOC whose image cannot be fetched", async function () {
      window.fetch.and.resolveTo(new Response('', { status: 403 }));

      await controller._loadLayoutMocs([
        { alias: 'brokenMoc', src: 'https://img.example/gone.png', name: 'Gone' },
      ]);

      expect(assets.length).toBe(0);
      expect(Assets.cache.has('brokenMoc')).toBeFalse();
      expect(console.error).toHaveBeenCalled();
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

    beforeEach(async function () {
      controller = Object.create(LayoutController.prototype);
      assets = [];
      controller.trackData = {
        bundles: [
          { assets },
          { assets: [{ alias: 'photoOutlineSvg', src: 'photo-outline.svg' }] },
        ],
      };
      spyOn(controller, 'createComponentBrowser').and.stub();
      spyOn(controller, '_maxTextureSize').and.returnValue(4096);
      spyOn(controller, 'extractTrackImage').and.resolveTo(new Image());
      spyOn(console, 'warn');
      await serveImages();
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

      await controller._loadLayoutMocs([
        { alias: 'photoOutlineSvg', src: 'https://img.example/evil.png', name: 'Evil' },
      ]);

      expect(window.fetch).not.toHaveBeenCalled();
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

    it("leaves the texture out of the cache, for its caller to key", async function () {
      const canvas = document.createElement('canvas');
      canvas.width = 4;
      canvas.height = 4;

      const { texture } = await controller._textureFromDataUrl(canvas.toDataURL('image/png'));

      expect(Assets.cache.has(texture.source.resource)).toBeFalse();
      texture.destroy(true);
    });
  });

  describe("_loadLayoutMocs with an image too large for the GPU", function () {
    it("keeps the MOC's scale and records how much its image shrank", async function () {
      const controller = Object.create(LayoutController.prototype);
      const assets = [];
      controller.trackData = { bundles: [{ assets }] };
      spyOn(controller, 'createComponentBrowser').and.stub();
      spyOn(controller, '_backgroundLoadRemaining').and.stub();
      spyOn(controller, '_maxTextureSize').and.returnValue(6);
      spyOn(controller, 'extractTrackImage').and.resolveTo(new Image());
      const canvas = document.createElement('canvas');
      canvas.width = 12;
      canvas.height = 4;

      await controller._loadLayoutMocs([{
        alias: 'bigMoc', name: 'Big', scale: 2, textureData: canvas.toDataURL('image/png'),
      }]);

      const track = assets.find((t) => t.alias === 'bigMoc');
      expect(track.scale).toBe(2);
      expect(track.textureRatio).toBe(0.5);
      controller.app = { renderer: { extract: { base64: jasmine.createSpy('base64') } } };
      const [saved] = await controller._serializeMocs(['bigMoc']);
      expect(saved.scale).toBe(2);
      expect(saved.textureData).toBe(canvas.toDataURL('image/png'));
      expect(controller.app.renderer.extract.base64).not.toHaveBeenCalled();
      Assets.cache.get('bigMoc')?.destroy(true);
      Assets.cache.remove('bigMoc');
    });
  });

  describe("_loadLayoutMocs with a cloud image and a GPU limit", function () {
    let controller;
    let assets;

    /**
     * Register one cloud MOC of scale 2 whose image is the given size, on a GPU
     * whose limit is 6 pixels.
     */
    async function loadCloudMoc(width, height) {
      await serveImages(width, height);
      await controller._loadLayoutMocs([
        { alias: 'mocCloudImage', src: 'https://img.example/big.png', name: 'Cloud', scale: 2 },
      ]);
      return { track: assets[0], texture: Assets.cache.get('mocCloudImage') };
    }

    beforeEach(function () {
      controller = Object.create(LayoutController.prototype);
      assets = [];
      controller.trackData = { bundles: [{ assets }] };
      spyOn(controller, 'createComponentBrowser').and.stub();
      spyOn(controller, '_maxTextureSize').and.returnValue(6);
      spyOn(controller, 'extractTrackImage').and.resolveTo(new Image());
    });

    afterEach(function () {
      uncache(assets);
    });

    it("shrinks a wide image to the limit and keeps the MOC's scale", async function () {
      const { track, texture } = await loadCloudMoc(12, 4);

      expect([texture.width, texture.height]).toEqual([6, 2]);
      expect(track.scale).toBe(2);
      expect(track.textureRatio).toBe(0.5);
    });

    it("shrinks a tall image to the limit and keeps the MOC's scale", async function () {
      const { track, texture } = await loadCloudMoc(4, 12);

      expect([texture.width, texture.height]).toEqual([2, 6]);
      expect(track.scale).toBe(2);
      expect(track.textureRatio).toBe(0.5);
    });

    it("records a thin image's shrink from its long side", async function () {
      const { track, texture } = await loadCloudMoc(1, 12);

      expect([texture.width, texture.height]).toEqual([1, 6]);
      expect(track.textureRatio).toBe(0.5);
    });

    it("caches the texture under the MOC's alias only", async function () {
      const { texture } = await loadCloudMoc(12, 4);

      expect(Assets.cache.has(texture.source.resource)).toBeFalse();
    });

    it("leaves an image exactly at the limit and its scale alone", async function () {
      const { track, texture } = await loadCloudMoc(6, 3);

      expect([texture.width, texture.height]).toEqual([6, 3]);
      expect(track.scale).toBe(2);
      expect(track.textureRatio).toBeUndefined();
    });

    it("leaves a smaller image and its scale alone", async function () {
      const { track, texture } = await loadCloudMoc(4, 2);

      expect([texture.width, texture.height]).toEqual([4, 2]);
      expect(track.scale).toBe(2);
      expect(track.textureRatio).toBeUndefined();
    });

    it("does not give a shrunk MOC with no scale one", async function () {
      await serveImages(12, 4);

      await controller._loadLayoutMocs([
        { alias: 'mocCloudImage', src: 'https://img.example/big.png', name: 'Cloud' },
      ]);

      expect(assets[0].scale).toBeUndefined();
      expect(Component.spriteScale(assets[0])).toBe(2);
    });

    it("still saves a shrunk MOC's original scale and full-size image", async function () {
      await serveImages(12, 4);
      await controller._loadLayoutMocs([
        { alias: 'mocCloudImage', src: 'https://img.example/big.png', name: 'Cloud', scale: 2 },
      ]);
      controller.app = { renderer: { extract: { base64: jasmine.createSpy('base64') } } };

      expect(controller._serializeMocTrack(assets[0], ['name', 'scale']))
        .toEqual({ name: 'Cloud', scale: 2 });
      const [saved] = await controller._serializeMocs(['mocCloudImage']);

      expect(saved.scale).toBe(2);
      expect(saved.textureRatio).toBeUndefined();
      expect(controller.app.renderer.extract.base64).not.toHaveBeenCalled();
      const image = await createImageBitmap(await (await fetch(saved.textureData)).blob());
      expect([image.width, image.height]).toEqual([12, 4]);
    });

    it("saves a shrunk cloud MOC's image without fetching its src again", async function () {
      // A presigned src expires, and the host may send no Content-Type.
      const canvas = document.createElement('canvas');
      canvas.width = 12;
      canvas.height = 4;
      const png = await new Promise((resolve) => { canvas.toBlob(resolve, 'image/png'); });
      const untyped = new Blob([png]);
      const realFetch = window.fetch.bind(window);
      let served = false;
      spyOn(window, 'fetch').and.callFake((url, ...rest) => {
        if (!String(url).startsWith('https://img.example/')) {
          return realFetch(url, ...rest);
        }
        const response = served ? new Response('', { status: 403 }) : new Response(untyped);
        served = true;
        return Promise.resolve(response);
      });
      await controller._loadLayoutMocs([
        { alias: 'mocCloudImage', src: 'https://img.example/big.png', name: 'Cloud', scale: 2 },
      ]);
      controller.app = { renderer: { extract: { base64: jasmine.createSpy('base64') } } };

      const [saved] = await controller._serializeMocs(['mocCloudImage']);

      expect(saved.textureData.startsWith('data:image/png;base64,')).toBeTrue();
      const image = new Image();
      image.src = saved.textureData;
      await image.decode();
      expect([image.width, image.height]).toEqual([12, 4]);
      expect(window.fetch.calls.allArgs().filter(([url]) => String(url)
        .startsWith('https://img.example/')).length).toBe(1);
    });

    it("draws a shrunk MOC at the size of its full image", async function () {
      const { track } = await loadCloudMoc(12, 4);

      expect(Component.spriteScale(track)).toBe(4);
    });

    it("leaves a MOC with no scale alone when its image fits", async function () {
      await serveImages(4, 2);

      await controller._loadLayoutMocs([
        { alias: 'mocCloudImage', src: 'https://img.example/small.png', name: 'Cloud' },
      ]);

      expect(assets[0].scale).toBeUndefined();
    });
  });

  describe("_loadLayoutMocs registering one alias twice at once", function () {
    let controller;
    let assets;
    let textureData;
    let release;
    let held;

    beforeEach(async function () {
      controller = Object.create(LayoutController.prototype);
      assets = [];
      controller.trackData = { bundles: [{ assets }] };
      spyOn(controller, 'createComponentBrowser').and.stub();
      spyOn(controller, '_maxTextureSize').and.returnValue(4096);
      spyOn(controller, 'extractTrackImage').and.resolveTo(new Image());
      await serveImages(4, 2);
      spyOn(controller, '_textureFromUrl').and.callThrough();
      spyOn(controller, '_textureFromDataUrl').and.callThrough();
      const canvas = document.createElement('canvas');
      canvas.width = 8;
      canvas.height = 8;
      textureData = canvas.toDataURL('image/png');
      held = new Promise((resolve) => { release = resolve; });
    });

    afterEach(function () {
      uncache(assets);
    });

    /** Hold the named image loader back until release() is called. */
    const holdBack = (name) => {
      const load = LayoutController.prototype[name];
      controller[name].and.callFake(async (...args) => {
        await held;
        return load.apply(controller, args);
      });
    };

    it("gives a track an image while its real one is extracted", async function () {
      // A browser rebuilt meanwhile appends every track's image.
      let extracting;
      const started = new Promise((resolve) => { extracting = resolve; });
      controller.extractTrackImage.and.callFake(() => {
        extracting();
        return held;
      });
      const real = new Image();
      real.src = textureData;

      const loading = controller._loadLayoutMocs([
        { alias: 'mocShared', src: 'https://img.example/s.png', name: 'Cloud' },
      ]);
      await started;
      const placeholder = assets[0].image;
      expect(placeholder).toBeInstanceOf(HTMLImageElement);
      release(real);
      await loading;

      expect(assets[0].image).toBe(placeholder);
      expect(placeholder.src).toBe(real.src);
    });

    it("drops an account's MOCs whose images finish after it signed out", async function () {
      controller._cloudMocs = { account: 'signed in' };
      holdBack('_textureFromUrl');

      const listing = controller._loadLayoutMocs([
        { alias: 'mocAccount', mocId: 'id-1', src: 'https://img.example/a.png', name: 'Mine' },
        { alias: 'mocShared', src: 'https://img.example/s.png', name: 'Public' },
      ]);
      controller._cloudMocs = null;
      release();
      await listing;

      expect(assets.map((t) => t.alias)).toEqual(['mocShared']);
      expect(Assets.cache.has('mocAccount')).toBeFalse();
      const { texture } = await controller._textureFromUrl.calls.first().returnValue;
      expect(texture.destroyed).toBeTrue();
    });

    it("keeps an account's MOCs while it stays signed in", async function () {
      controller._cloudMocs = { account: 'signed in' };

      await controller._loadLayoutMocs([
        { alias: 'mocAccount', mocId: 'id-1', src: 'https://img.example/a.png', name: 'Mine' },
      ]);

      expect(assets.map((t) => t.mocId)).toEqual(['id-1']);
    });

    it("drops a cloud image that finishes after a local import took the alias", async function () {
      holdBack('_textureFromUrl');

      const cloud = controller._loadLayoutMocs([
        { alias: 'mocShared', src: 'https://img.example/s.png', name: 'Cloud' },
      ]);
      await controller._loadLayoutMocs([{ alias: 'mocShared', textureData, name: 'Local' }]);
      release();
      await cloud;

      expect(assets.map((t) => t.name)).toEqual(['Local']);
      expect(Assets.cache.get('mocShared').width).toBe(8);
      const { texture } = await controller._textureFromUrl.calls.mostRecent().returnValue;
      expect(texture.destroyed).toBeTrue();
    });

    it("drops an embedded image that finishes after a cloud listing took it", async function () {
      holdBack('_textureFromDataUrl');

      const local = controller._loadLayoutMocs([
        { alias: 'mocShared', textureData, name: 'Local' },
      ]);
      await controller._loadLayoutMocs([
        { alias: 'mocShared', src: 'https://img.example/s.png', name: 'Cloud' },
      ]);
      release();
      await local;

      expect(assets.map((t) => t.name)).toEqual(['Cloud']);
      expect(Assets.cache.get('mocShared').width).toBe(4);
      const { texture } = await controller._textureFromDataUrl.calls.mostRecent().returnValue;
      expect(texture.destroyed).toBeTrue();
    });
  });
});
