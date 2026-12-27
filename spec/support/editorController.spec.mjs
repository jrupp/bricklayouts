/*!
 * Copyright (c) 2026 BrickLayouts. All rights reserved.
 */

import { EditorController } from "../../src/controller/editorController.js";
import { ImageCropController } from "../../src/controller/imageCropController.js";
import { Assets } from "../../src/pixi.mjs";
import { PolarVector } from "../../src/model/polarVector.js";

/**
 * Element ids the EditorController constructor binds listeners to. Building
 * them lets specs construct a real instance, which is required for anything
 * that touches the class's private fields — `Object.create(prototype)` does not
 * install those.
 */
const EDITOR_ELEMENT_IDS = [
  'componentAlias', 'componentBaseplateColor', 'componentBaseplateColorField',
  'componentBaseplateField', 'componentBaseplateToggle', 'componentCategories',
  'componentEditorClose', 'componentEditorConnectionsAdd', 'componentEditorConnectionsList',
  'componentEditorExit', 'componentEditorExport', 'componentEditorTest', 'componentName',
  'componentScale', 'connectionAngle', 'connectionAngleLock', 'connectionEditor',
  'connectionEditorClose', 'connectionEditorRefresh', 'connectionExitAngle',
  'connectionMagnitude', 'connectionMagnitudeLock', 'connectionNext', 'connectionType'
];

/** Element ids the editor shows and hides, but never binds listeners to. */
const EDITOR_PANEL_IDS = [
  'componentEditor', 'componentEditorConnections', 'componentAliasField',
  'componentScaleField', 'componentNameError'
];

/**
 * Injects the editor's DOM and the `Slip` global so `new EditorController(...)`
 * can bind its events. Slip normally arrives via a script tag in index.html;
 * stubbing it here keeps these specs independent of spec execution order.
 * @returns {HTMLDivElement} The container, for removal in afterEach
 */
function createEditorDom() {
  if (!window.Slip) {
    window.Slip = class Slip {};
  }
  const container = document.createElement('div');
  container.id = 'editorSpecFixture';
  EDITOR_ELEMENT_IDS.forEach((id) => {
    // These two have <option> children appended to them during binding.
    const isSelect = id === 'componentCategories' || id === 'componentBaseplateColor';
    const element = document.createElement(isSelect ? 'select' : 'input');
    element.id = id;
    container.appendChild(element);
  });
  EDITOR_PANEL_IDS.forEach((id) => {
    const element = document.createElement('div');
    element.id = id;
    element.className = 'hidden';
    container.appendChild(element);
  });
  document.body.appendChild(container);
  return container;
}

/**
 * A LayoutController stand-in with the surface EditorController touches.
 * @returns {Object}
 */
function createFakeLayoutController() {
  return {
    categories: new Map([['structures', 'Structures']]),
    trackData: { bundles: [{ assets: [] }] },
    extractTrackImage: jasmine.createSpy('extractTrackImage')
      .and.returnValue(Promise.resolve({})),
    createComponentBrowser: jasmine.createSpy('createComponentBrowser'),
    saveMocToCloud: jasmine.createSpy('saveMocToCloud')
      .and.returnValue(Promise.resolve(null)),
  };
}

/**
 * Builds a real EditorController, so its private fields exist, against a
 * throwaway copy of the elements its constructor binds to. Specs that stub
 * `document.getElementById` must call this before stubbing it.
 * @param {Object} [layoutController]
 * @returns {EditorController}
 */
function constructEditor(layoutController = createFakeLayoutController()) {
  const fixture = createEditorDom();
  try {
    return new EditorController(layoutController, false);
  } finally {
    fixture.remove();
  }
}

describe("EditorController", function () {
  describe("computePrefill", function () {
    it("returns studs when both dimensions are multiples of 16", function () {
      const texture = { width: 32, height: 64 };
      const result = EditorController.computePrefill(texture.width, texture.height);
      expect(result).toEqual({ width: 2, height: 4, units: 'studs' });
    });

    it("returns studs for large square multiples of 16", function () {
      const texture = { width: 320, height: 320 };
      const result = EditorController.computePrefill(texture.width, texture.height);
      expect(result).toEqual({ width: 20, height: 20, units: 'studs' });
    });

    it("returns inches for dimensions that are integer multiples of 51.2", function () {
      // 51.2 * 5 = 256, which is also a multiple of 16, so studs wins by priority
      // Use a case where only inches makes sense - but any integer multiple of 51.2
      // is also a multiple of 16, so studs will always take priority for inches.
      // Verify that priority ordering: 256 x 256 → studs (16, 16), not inches (5, 5)
      const texture = { width: 256, height: 256 };
      const result = EditorController.computePrefill(texture.width, texture.height);
      expect(result).toEqual({ width: 16, height: 16, units: 'studs' });
    });

    it("returns centimeters when dimensions are multiples of 20 but not 16", function () {
      const texture = { width: 60, height: 100 };
      const result = EditorController.computePrefill(texture.width, texture.height);
      expect(result).toEqual({ width: 3, height: 5, units: 'centimeters' });
    });

    it("returns millimeters when dimensions are multiples of 2 but not 16 or 20", function () {
      const texture = { width: 6, height: 14 };
      const result = EditorController.computePrefill(texture.width, texture.height);
      expect(result).toEqual({ width: 3, height: 7, units: 'millimeters' });
    });

    it("returns millimeters for dimensions divisible by 2 but not 16 or 20", function () {
      const texture = { width: 30, height: 30 };
      const result = EditorController.computePrefill(texture.width, texture.height);
      expect(result).toEqual({ width: 15, height: 15, units: 'millimeters' });
    });

    it("returns null when no unit yields whole numbers", function () {
      const texture = { width: 33, height: 33 };
      const result = EditorController.computePrefill(texture.width, texture.height);
      expect(result).toBeNull();
    });

    it("returns null when only one dimension is a whole number in a unit", function () {
      // 32 is multiple of 16 (2 studs), 33 is not
      const texture = { width: 32, height: 33 };
      const result = EditorController.computePrefill(texture.width, texture.height);
      expect(result).toBeNull();
    });

    it("returns null for zero dimensions", function () {
      expect(EditorController.computePrefill(0, 32)).toBeNull();
      expect(EditorController.computePrefill(32, 0)).toBeNull();
    });

    it("returns null for negative dimensions", function () {
      expect(EditorController.computePrefill(-16, 16)).toBeNull();
    });

    it("returns null for non-finite dimensions", function () {
      expect(EditorController.computePrefill(NaN, 16)).toBeNull();
      expect(EditorController.computePrefill(16, Infinity)).toBeNull();
    });

    it("prioritizes studs over centimeters when both apply", function () {
      // 80 is divisible by both 16 (5 studs) and 20 (4 cm) - studs wins
      const texture = { width: 80, height: 80 };
      const result = EditorController.computePrefill(texture.width, texture.height);
      expect(result.units).toBe('studs');
      expect(result.width).toBe(5);
      expect(result.height).toBe(5);
    });

    it("handles a 16x16 texture as 1x1 studs", function () {
      const texture = { width: 16, height: 16 };
      const result = EditorController.computePrefill(texture.width, texture.height);
      expect(result).toEqual({ width: 1, height: 1, units: 'studs' });
    });

    it("handles a non-square studs texture", function () {
      const texture = { width: 48, height: 96 };
      const result = EditorController.computePrefill(texture.width, texture.height);
      expect(result).toEqual({ width: 3, height: 6, units: 'studs' });
    });
  });

  describe("category dropdown", function () {
    const allCategories = () => new Map([
      ['9V', 'Track'], ['baseplates', 'Baseplates'], ['structures', 'Structures'],
      ['table', 'Tables'], ['custom', 'Custom'], ['mine', 'My MOCs']
    ]);
    let fixture;

    beforeEach(function () {
      fixture = createEditorDom();
    });

    afterEach(function () {
      fixture.remove();
    });

    it("hides My MOCs and Custom and puts Structures first", function () {
      const layoutController = createFakeLayoutController();
      layoutController.categories = allCategories();
      new EditorController(layoutController, false);
      const options = Array.from(document.getElementById('componentCategories').options);
      expect(options.map((o) => o.value)).toEqual(['structures', '9V', 'baseplates', 'table']);
    });

    it("selects Structures by default and shows its baseplate option", function () {
      const layoutController = createFakeLayoutController();
      layoutController.categories = allCategories();
      new EditorController(layoutController, false);
      expect(document.getElementById('componentCategories').value).toBe('structures');
      expect(document.getElementById('componentBaseplateField').classList.contains('hidden'))
        .toBeFalse();
    });

    it("leaves the shared category map unchanged", function () {
      const layoutController = createFakeLayoutController();
      layoutController.categories = allCategories();
      new EditorController(layoutController, false);
      expect([...layoutController.categories.keys()])
        .toEqual(['9V', 'baseplates', 'structures', 'table', 'custom', 'mine']);
    });
  });

  describe("exportComponent", function () {
    let controller;
    let saveAsSpy;
    let logSpy;
    let fixture;

    beforeEach(function () {
      logSpy = spyOn(console, 'log');
      saveAsSpy = spyOn(window, 'saveAs').and.stub();
      fixture = createEditorDom();
      controller = new EditorController(createFakeLayoutController(), false);
      controller.baseData = {
        alias: 'testAlias',
        name: 'Test',
        category: 'structures',
        src: '',
        scale: 1,
        type: 0,
        make: 0,
        connections: []
      };
    });

    afterEach(function () {
      fixture.remove();
    });

    it("does not trigger a file download for non-admins", async function () {
      controller.isAdmin = false;
      await controller.exportComponent();
      expect(saveAsSpy).not.toHaveBeenCalled();
    });

    it("triggers a file download for admins", async function () {
      controller.isAdmin = true;
      await controller.exportComponent();
      expect(saveAsSpy).toHaveBeenCalledTimes(1);
      const [blob, filename] = saveAsSpy.calls.mostRecent().args;
      expect(blob).toEqual(jasmine.any(Blob));
      expect(filename).toBe('testAlias.json');
    });
  });

  describe("exportComponent cloud save", function () {
    let controller;
    let layoutController;
    let fixture;
    let exportButton;

    beforeEach(function () {
      spyOn(console, 'log');
      spyOn(window, 'saveAs').and.stub();
      fixture = createEditorDom();
      exportButton = document.getElementById('componentEditorExport');
      layoutController = createFakeLayoutController();
      // A real instance, not Object.create: exportComponent's re-entrancy guard
      // lives in a private field, which only a real construction installs.
      controller = new EditorController(layoutController, false);
      controller.baseData = {
        alias: 'testAlias',
        name: 'Test',
        category: 'structures',
        src: '',
        scale: 1,
        type: 0,
        make: 0,
        connections: []
      };
      controller.committed = false;
      controller.currentAlias = 'testAlias';
    });

    afterEach(function () {
      fixture.remove();
    });

    it("saves the committed MOC to the cloud with its alias", async function () {
      await controller.exportComponent();
      expect(layoutController.saveMocToCloud).toHaveBeenCalledWith('testAlias');
    });

    it("syncs the alias when the cloud save re-keys it", async function () {
      layoutController.saveMocToCloud.and.returnValue(Promise.resolve('mocNEW'));
      await controller.exportComponent();
      expect(controller.baseData.alias).toBe('mocNEW');
      expect(controller.currentAlias).toBe('mocNEW');
    });

    it("keeps the original alias when no re-key happens", async function () {
      await controller.exportComponent();
      expect(controller.baseData.alias).toBe('testAlias');
      expect(controller.currentAlias).toBe('testAlias');
    });

    it("does not reject when the cloud save fails, so the editor closes", async function () {
      layoutController.saveMocToCloud.and.returnValue(Promise.reject(new Error('offline')));
      spyOn(console, 'error');

      await expectAsync(controller.exportComponent()).toBeResolved();
      expect(controller.baseData.alias).toBe('testAlias');
    });

    it("joins the in-flight commit instead of creating a duplicate cloud MOC", async function () {
      // The guard is set synchronously, so the second call lands while the first
      // is still awaiting its cloud save.
      const first = controller.exportComponent();
      const second = controller.exportComponent();

      await Promise.all([first, second]);

      expect(layoutController.saveMocToCloud).toHaveBeenCalledTimes(1);
      expect(layoutController.trackData.bundles[0].assets.length).toBe(1);
    });

    it("allows a later commit once the in-flight one has settled", async function () {
      await controller.exportComponent();
      await controller.exportComponent();

      expect(layoutController.saveMocToCloud).toHaveBeenCalledTimes(2);
    });

    it("disables the commit button while the commit is in flight", async function () {
      let releaseSave;
      layoutController.saveMocToCloud.and.returnValue(
        new Promise((resolve) => { releaseSave = resolve; })
      );

      const pending = controller.exportComponent();
      expect(exportButton.hasAttribute('disabled')).toBeTrue();

      releaseSave(null);
      await pending;
      expect(exportButton.hasAttribute('disabled')).toBeFalse();
    });

    it("leaves the next session alone when the editor is left while saving", async function () {
      let releaseSave;
      layoutController.saveMocToCloud.and.returnValue(
        new Promise((resolve) => { releaseSave = resolve; })
      );
      const pending = controller.exportComponent();
      await Promise.resolve();
      controller.reset();

      releaseSave('mocNEW');
      await pending;

      // A cloud alias left behind would have the next reset destroy the saved
      // MOC's texture, as an uncommitted one.
      expect(controller.currentAlias).toBeNull();
      expect(controller.baseData.alias).not.toBe('mocNEW');
      expect(controller.committed).toBeFalse();
    });

    it("starts a fresh commit after the editor was left while saving", async function () {
      let releaseSave;
      layoutController.saveMocToCloud.and.returnValue(
        new Promise((resolve) => { releaseSave = resolve; })
      );
      const left = controller.exportComponent();
      await Promise.resolve();
      controller.reset();
      expect(exportButton.hasAttribute('disabled')).toBeFalse();

      layoutController.saveMocToCloud.and.resolveTo(null);
      controller.baseData = { ...controller.baseData, alias: 'nextAlias' };
      controller.currentAlias = 'nextAlias';
      const next = controller.exportComponent();
      expect(next).not.toBe(left);
      releaseSave(null);
      await Promise.all([left, next]);

      expect(layoutController.saveMocToCloud).toHaveBeenCalledWith('nextAlias');
    });

    it("re-enables the commit button when the commit fails", async function () {
      layoutController.extractTrackImage.and.returnValue(Promise.reject(new Error('boom')));

      await expectAsync(controller.exportComponent()).toBeRejected();
      expect(exportButton.hasAttribute('disabled')).toBeFalse();
    });
  });

  describe("setTexture", function () {
    let controller;
    const alias = 'test-alias-' + Math.random().toString(36).slice(2);

    beforeEach(function () {
      controller = Object.create(EditorController.prototype);
      controller.currentAlias = null;
      controller.texture = null;
    });

    afterEach(function () {
      Assets.cache.remove(alias);
    });

    it("replaces this.texture", function () {
      const t1 = { width: 32, height: 32 };
      const t2 = { width: 16, height: 16 };
      controller.setTexture(t1);
      expect(controller.texture).toBe(t1);
      controller.setTexture(t2);
      expect(controller.texture).toBe(t2);
    });

    it("keeps the Assets cache entry in sync with the current alias", function () {
      // Regression: after crop, Component reads Assets.get(baseData.alias) — if
      // the cache still points at the pre-crop texture, the component renders
      // the wrong image (scaled to fit the target size instead of the cropped
      // region).
      const original = { width: 512, height: 512, id: 'original' };
      const cropped = { width: 256, height: 512, id: 'cropped' };
      controller.currentAlias = alias;
      controller.setTexture(original);
      expect(Assets.cache.get(alias)).toBe(original);
      controller.setTexture(cropped);
      expect(Assets.cache.get(alias)).toBe(cropped);
    });

    it("does not touch the cache when currentAlias is unset", function () {
      const before = Assets.cache.get(alias);
      controller.currentAlias = null;
      controller.setTexture({ width: 32, height: 32 });
      expect(Assets.cache.get(alias)).toBe(before);
    });
  });

  describe("reset", function () {
    let controller;
    let scaleInput;
    let aliasInput;
    let nameInput;
    let categories;
    let bpToggle;
    let bpColor;
    let bpField;
    let bpColorField;
    let connectionsList;
    let sizeDialog;
    let cropDialog;
    let connectionEditor;
    let geiSpy;

    beforeEach(function () {
      controller = constructEditor();
      controller.newComp = null;
      controller.testComps = [];
      controller.currentAlias = null;
      controller.texture = null;
      controller.baseData = { alias: 'x', name: 'x', category: 'x', scale: 5, connections: [], onbp: 0xff0000 };

      scaleInput = document.createElement('input');
      scaleInput.value = '5';
      aliasInput = document.createElement('input');
      aliasInput.value = 'staleAlias';
      nameInput = document.createElement('input');
      nameInput.value = 'Stale Name';
      categories = document.createElement('select');
      ['9V', 'structures', 'trees'].forEach((v) => {
        const opt = document.createElement('option');
        opt.value = v;
        categories.appendChild(opt);
      });
      categories.selectedIndex = 1; // structures
      bpToggle = document.createElement('input');
      bpToggle.type = 'checkbox';
      bpToggle.checked = true;
      bpColor = document.createElement('select');
      ['#ff0000', '#00ff00'].forEach((v) => {
        const opt = document.createElement('option');
        opt.value = v;
        bpColor.appendChild(opt);
      });
      bpColor.selectedIndex = 1;
      bpField = document.createElement('div');
      bpField.classList.remove('hidden');
      bpColorField = document.createElement('div');
      bpColorField.classList.remove('hidden');
      connectionsList = document.createElement('ul');
      connectionsList.innerHTML = '<li>stale</li>';
      sizeDialog = document.createElement('dialog');
      sizeDialog.id = 'editorSizeDialog';
      document.body.appendChild(sizeDialog);
      cropDialog = document.createElement('dialog');
      cropDialog.id = 'editorCropDialog';
      document.body.appendChild(cropDialog);
      connectionEditor = document.createElement('div');
      connectionEditor.setAttribute('data-connection', '3');

      geiSpy = spyOn(document, 'getElementById');
      geiSpy.and.returnValue(null);
      geiSpy.withArgs('componentScale').and.returnValue(scaleInput);
      geiSpy.withArgs('componentAlias').and.returnValue(aliasInput);
      geiSpy.withArgs('componentName').and.returnValue(nameInput);
      geiSpy.withArgs('componentCategories').and.returnValue(categories);
      geiSpy.withArgs('componentBaseplateToggle').and.returnValue(bpToggle);
      geiSpy.withArgs('componentBaseplateColor').and.returnValue(bpColor);
      geiSpy.withArgs('componentBaseplateField').and.returnValue(bpField);
      geiSpy.withArgs('componentBaseplateColorField').and.returnValue(bpColorField);
      geiSpy.withArgs('componentEditorConnectionsList').and.returnValue(connectionsList);
      geiSpy.withArgs('editorSizeDialog').and.returnValue(sizeDialog);
      geiSpy.withArgs('editorCropDialog').and.returnValue(cropDialog);
      geiSpy.withArgs('connectionEditor').and.returnValue(connectionEditor);
    });

    afterEach(function () {
      sizeDialog.remove();
      cropDialog.remove();
    });

    it("clears internal state (texture, baseData, testComps)", function () {
      controller.testComps = [{ destroy: jasmine.createSpy('destroy') }];
      controller.texture = { width: 32, height: 32 };
      controller.reset();
      expect(controller.texture).toBeNull();
      expect(controller.testComps).toHaveSize(0);
      expect(controller.baseData.alias).toBe('newComponent');
      expect(controller.baseData.name).toBe('New Component');
      expect(controller.baseData.category).toBe('structures');
    });

    it("resets form inputs so a subsequent session starts fresh", function () {
      // Regression: category/baseplate/etc. carried over into the next editor
      // session because onComponentSave re-reads the DOM. reset() must clear
      // these back to defaults.
      controller.reset();
      expect(scaleInput.value).toBe('1');
      expect(aliasInput.value).toBe('newComponent');
      expect(nameInput.value).toBe('New Component');
      expect(categories.options[categories.selectedIndex].value).toBe('structures');
      expect(bpToggle.checked).toBeFalse();
      expect(bpColor.selectedIndex).toBe(0);
      expect(bpField.classList.contains('hidden')).toBeFalse();
      expect(bpColorField.classList.contains('hidden')).toBeTrue();
      expect(connectionsList.innerHTML).toBe('');
    });

    it("clears a stale blank-name error so the next session starts clean", function () {
      // The user cleared the name, saw the error, then abandoned the edit. The
      // name reset above puts a valid one back, so the error must go with it.
      const nameField = document.createElement('div');
      nameField.appendChild(nameInput);
      nameField.classList.add('invalid');
      const nameError = document.createElement('output');
      nameError.textContent = 'Name is required';
      geiSpy.withArgs('componentNameError').and.returnValue(nameError);

      controller.reset();

      expect(nameField.classList.contains('invalid')).toBeFalse();
      expect(nameError.textContent).toBe('');
    });

    it("removes transient dialogs and hides the connection editor", function () {
      controller.reset();
      expect(document.getElementById.calls.any()).toBeTrue();
      expect(sizeDialog.parentNode).toBeNull();
      expect(cropDialog.parentNode).toBeNull();
      expect(connectionEditor.classList.contains('hidden')).toBeTrue();
      expect(connectionEditor.getAttribute('data-connection')).toBe('-1');
    });
  });

  describe("texture protection", function () {
    let controller;
    const alias = 'test-commit-alias-' + Math.random().toString(36).slice(2);

    function makeTexture() {
      return { width: 32, height: 32, destroy: jasmine.createSpy('destroy') };
    }

    beforeEach(function () {
      controller = constructEditor();
      controller.newComp = null;
      controller.testComps = [];
      controller.currentAlias = alias;
      controller.texture = makeTexture();
      controller.committed = false;
      controller.baseData = {
        alias,
        name: 'Committed',
        category: '9V',
        src: '',
        image: controller.texture,
        scale: 1.0,
        make: 0,
        type: 0,
        connections: []
      };
      Assets.cache.set(alias, controller.texture);
    });

    afterEach(function () {
      Assets.cache.remove(alias);
    });

    describe("setTexture", function () {
      it("replaces the cached texture when not committed", function () {
        const replacement = makeTexture();
        controller.setTexture(replacement);
        expect(Assets.cache.get(alias)).toBe(replacement);
      });

      it("leaves the cache alone when committed", function () {
        const original = Assets.cache.get(alias);
        controller.committed = true;
        controller.setTexture(makeTexture());
        expect(Assets.cache.get(alias)).toBe(original);
      });

      it("still updates this.texture when committed (so editor can move on)", function () {
        controller.committed = true;
        const next = makeTexture();
        controller.setTexture(next);
        expect(controller.texture).toBe(next);
      });
    });

    describe("reset", function () {
      let scaleInput, aliasInput, nameInput, categories, bpToggle, bpColor,
          bpField, bpColorField, connectionsList, sizeDialog, cropDialog,
          connectionEditor, geiSpy;

      beforeEach(function () {
        scaleInput = document.createElement('input');
        aliasInput = document.createElement('input');
        nameInput = document.createElement('input');
        categories = document.createElement('select');
        ['9V', 'structures'].forEach((v) => {
          const opt = document.createElement('option');
          opt.value = v;
          categories.appendChild(opt);
        });
        bpToggle = document.createElement('input');
        bpToggle.type = 'checkbox';
        bpColor = document.createElement('select');
        const opt = document.createElement('option');
        opt.value = '#ff0000';
        bpColor.appendChild(opt);
        bpField = document.createElement('div');
        bpColorField = document.createElement('div');
        connectionsList = document.createElement('ul');
        sizeDialog = document.createElement('dialog');
        sizeDialog.id = 'editorSizeDialog';
        document.body.appendChild(sizeDialog);
        cropDialog = document.createElement('dialog');
        cropDialog.id = 'editorCropDialog';
        document.body.appendChild(cropDialog);
        connectionEditor = document.createElement('div');

        geiSpy = spyOn(document, 'getElementById');
        geiSpy.and.returnValue(null);
        geiSpy.withArgs('componentScale').and.returnValue(scaleInput);
        geiSpy.withArgs('componentAlias').and.returnValue(aliasInput);
        geiSpy.withArgs('componentName').and.returnValue(nameInput);
        geiSpy.withArgs('componentCategories').and.returnValue(categories);
        geiSpy.withArgs('componentBaseplateToggle').and.returnValue(bpToggle);
        geiSpy.withArgs('componentBaseplateColor').and.returnValue(bpColor);
        geiSpy.withArgs('componentBaseplateField').and.returnValue(bpField);
        geiSpy.withArgs('componentBaseplateColorField').and.returnValue(bpColorField);
        geiSpy.withArgs('componentEditorConnectionsList').and.returnValue(connectionsList);
        geiSpy.withArgs('editorSizeDialog').and.returnValue(sizeDialog);
        geiSpy.withArgs('editorCropDialog').and.returnValue(cropDialog);
        geiSpy.withArgs('connectionEditor').and.returnValue(connectionEditor);
      });

      afterEach(function () {
        sizeDialog.remove();
        cropDialog.remove();
      });

      it("destroys and removes the cached texture when not committed", function () {
        const tex = controller.texture;
        controller.reset();
        expect(tex.destroy).toHaveBeenCalledWith(true);
        expect(Assets.cache.get(alias)).toBeUndefined();
      });

      it("leaves the cached texture intact when committed", function () {
        const tex = controller.texture;
        controller.committed = true;
        controller.reset();
        expect(tex.destroy).not.toHaveBeenCalled();
        expect(Assets.cache.get(alias)).toBe(tex);
      });

      it("clears the committed flag so the next session behaves normally", function () {
        controller.committed = true;
        controller.reset();
        expect(controller.committed).toBeFalse();
      });
    });
  });

  describe("exportComponent commit", function () {
    let controller;
    let bundleAssets;
    let extractSpy;
    let generatedImage;
    let fixture;

    beforeEach(function () {
      spyOn(console, 'log');
      spyOn(window, 'saveAs').and.stub();
      generatedImage = document.createElement('img');
      bundleAssets = [];
      extractSpy = jasmine.createSpy('extractTrackImage')
        .and.returnValue(Promise.resolve(generatedImage));
      fixture = createEditorDom();
      const layoutController = createFakeLayoutController();
      layoutController.trackData = { bundles: [{ assets: bundleAssets }] };
      layoutController.extractTrackImage = extractSpy;
      controller = new EditorController(layoutController, false);
      controller.committed = false;
      controller.currentAlias = 'ea';
      controller.texture = { width: 16, height: 16 };
      controller.baseData = {
        alias: 'ea',
        name: 'Exported Alias',
        category: '9V',
        src: '',
        image: controller.texture,
        scale: 1.0,
        make: 0,
        type: 0,
        connections: [
          { type: 1, vector: new PolarVector(10, 0.5, 0.25), next: 0 }
        ]
      };
    });

    afterEach(function () {
      fixture.remove();
    });

    it("pushes a copy of baseData onto trackData.bundles[0].assets", async function () {
      await controller.exportComponent();
      expect(bundleAssets.length).toBe(1);
      expect(bundleAssets[0]).not.toBe(controller.baseData);
      expect(bundleAssets[0].alias).toBe('ea');
      expect(bundleAssets[0].name).toBe('Exported Alias');
    });

    it("deep-copies connections so later edits do not clobber the committed track", async function () {
      await controller.exportComponent();
      const committed = bundleAssets[0];
      expect(committed.connections).not.toBe(controller.baseData.connections);
      expect(committed.connections[0]).not.toBe(controller.baseData.connections[0]);
      expect(committed.connections[0].vector).not.toBe(controller.baseData.connections[0].vector);

      controller.baseData.connections[0].vector.magnitude = 999;
      controller.baseData.connections[0].next = 42;
      expect(committed.connections[0].vector.magnitude).toBe(10);
      expect(committed.connections[0].next).toBe(0);
    });

    it("generates a track image via layoutController.extractTrackImage", async function () {
      await controller.exportComponent();
      expect(extractSpy).toHaveBeenCalledTimes(1);
      expect(extractSpy).toHaveBeenCalledWith(bundleAssets[0]);
      expect(bundleAssets[0].image).toBe(generatedImage);
    });

    it("sets the committed flag on success", async function () {
      expect(controller.committed).toBeFalse();
      await controller.exportComponent();
      expect(controller.committed).toBeTrue();
    });

    describe("after the first commit", function () {
      beforeEach(async function () {
        await controller.exportComponent();
      });

      it("never adds another asset no matter how many times it is saved", async function () {
        await controller.exportComponent();
        await controller.exportComponent();
        await controller.exportComponent();
        expect(bundleAssets.length).toBe(1);
        expect(controller.committed).toBeTrue();
      });

      it("updates the existing asset in place with the edited properties", async function () {
        const existing = bundleAssets[0];
        controller.baseData.name = 'Renamed';
        controller.baseData.category = 'structures';
        controller.baseData.scale = 2.5;
        controller.baseData.onbp = 0x00ff00;
        await controller.exportComponent();
        expect(bundleAssets[0]).toBe(existing);
        expect(existing.name).toBe('Renamed');
        expect(existing.category).toBe('structures');
        expect(existing.scale).toBe(2.5);
        expect(existing.onbp).toBe(0x00ff00);
      });

      it("regenerates the track image for the existing asset", async function () {
        const existing = bundleAssets[0];
        const updatedImage = document.createElement('img');
        extractSpy.and.returnValue(Promise.resolve(updatedImage));
        await controller.exportComponent();
        expect(extractSpy).toHaveBeenCalledTimes(2);
        expect(extractSpy.calls.mostRecent().args[0]).toBe(existing);
        expect(existing.image).toBe(updatedImage);
      });

      it("deep-copies edited connections into the existing asset", async function () {
        const existing = bundleAssets[0];
        controller.baseData.connections = [
          { type: 2, vector: new PolarVector(20, 1.0, 0.5), next: 1 },
          { type: 3, vector: new PolarVector(30, 1.5, 0.75), next: 0 }
        ];
        await controller.exportComponent();
        expect(existing.connections.length).toBe(2);
        expect(existing.connections).not.toBe(controller.baseData.connections);
        expect(existing.connections[0]).not.toBe(controller.baseData.connections[0]);
        expect(existing.connections[0].vector).not.toBe(controller.baseData.connections[0].vector);
        expect(existing.connections[1].vector.magnitude).toBe(30);

        controller.baseData.connections[0].vector.magnitude = 999;
        expect(existing.connections[0].vector.magnitude).toBe(20);
      });

      it("refreshes the component browser on every save", async function () {
        await controller.exportComponent();
        expect(controller.layoutController.createComponentBrowser).toHaveBeenCalledTimes(2);
      });

      it("leaves the bundle untouched when the alias no longer matches an asset", async function () {
        const existing = bundleAssets[0];
        controller.baseData.alias = 'renamedAlias';
        controller.baseData.name = 'Renamed';
        await controller.exportComponent();
        expect(bundleAssets.length).toBe(1);
        expect(bundleAssets[0]).toBe(existing);
        expect(existing.alias).toBe('ea');
        expect(existing.name).toBe('Exported Alias');
        expect(extractSpy).toHaveBeenCalledTimes(1);
      });

      it("updates the matching asset when the bundle holds several assets", async function () {
        bundleAssets.unshift({ alias: 'other', name: 'Other' });
        const existing = bundleAssets[1];
        controller.baseData.name = 'Renamed';
        await controller.exportComponent();
        expect(bundleAssets.length).toBe(2);
        expect(bundleAssets[0].name).toBe('Other');
        expect(bundleAssets[1]).toBe(existing);
        expect(existing.name).toBe('Renamed');
      });

      it("adds a second asset once an alias change has cleared the committed flag", async function () {
        // onComponentSave clears `committed` when an admin renames the alias,
        // which makes the next export a fresh component rather than an update.
        controller.committed = false;
        controller.baseData.alias = 'renamedAlias';
        await controller.exportComponent();
        expect(bundleAssets.length).toBe(2);
        expect(bundleAssets[0].alias).toBe('ea');
        expect(bundleAssets[1].alias).toBe('renamedAlias');
        expect(controller.committed).toBeTrue();
      });
    });
  });

  describe("onComponentSave", function () {
    let controller;
    let scaleInput;
    let aliasInput;
    let nameInput;
    let categories;
    let bpToggle;
    let bpColor;
    let geiSpy;

    beforeEach(function () {
      controller = Object.create(EditorController.prototype);
      controller.isAdmin = true;
      controller.committed = true;
      controller.baseData = {
        alias: 'originalAlias',
        name: 'Original',
        category: '9V',
        connections: []
      };
      controller.newComp = { sprite: { scale: { set: jasmine.createSpy('set') } } };

      scaleInput = document.createElement('input');
      scaleInput.value = '1';
      aliasInput = document.createElement('input');
      aliasInput.value = 'originalAlias';
      nameInput = document.createElement('input');
      nameInput.value = 'Original';
      // index.html wraps this in #componentNameField, and onComponentSave marks
      // that wrapper invalid, so the input needs a real parent here.
      document.createElement('div').appendChild(nameInput);
      categories = document.createElement('select');
      ['9V', 'structures', 'trees'].forEach((v) => {
        const opt = document.createElement('option');
        opt.value = v;
        categories.appendChild(opt);
      });
      categories.selectedIndex = 0;
      bpToggle = document.createElement('input');
      bpToggle.type = 'checkbox';
      bpColor = document.createElement('select');
      const colorOpt = document.createElement('option');
      colorOpt.value = '#ff0000';
      bpColor.appendChild(colorOpt);

      spyOn(console, 'log');
      geiSpy = spyOn(document, 'getElementById').and.returnValue(null);
      geiSpy.withArgs('componentScale').and.returnValue(scaleInput);
      geiSpy.withArgs('componentAlias').and.returnValue(aliasInput);
      geiSpy.withArgs('componentName').and.returnValue(nameInput);
      geiSpy.withArgs('componentCategories').and.returnValue(categories);
      geiSpy.withArgs('componentBaseplateToggle').and.returnValue(bpToggle);
      geiSpy.withArgs('componentBaseplateColor').and.returnValue(bpColor);
    });

    it("draws a MOC shrunk to fit the GPU at its full image's size", function () {
      Object.assign(controller.baseData, { type: 'track', textureRatio: 0.5 });
      scaleInput.value = '2';

      controller.onComponentSave();

      expect(controller.baseData.scale).toBe(2);
      expect(controller.newComp.sprite.scale.set).toHaveBeenCalledWith(4);
    });

    it("keeps a shrunk tileable MOC's sprite at its saved scale", function () {
      // Its tile scale already makes up for the shrink.
      Object.assign(controller.baseData, { type: 'tileable', textureRatio: 0.5 });

      controller.onComponentSave();

      expect(controller.newComp.sprite.scale.set).toHaveBeenCalledWith(1);
    });

    it("keeps the committed flag when an admin saves without renaming", function () {
      nameInput.value = 'Renamed';
      controller.onComponentSave();
      expect(controller.baseData.alias).toBe('originalAlias');
      expect(controller.baseData.name).toBe('Renamed');
      expect(controller.committed).toBeTrue();
    });

    it("refuses a blank name and puts the previous one back", function () {
      // Every consumer assumes a MOC has a name -- createComponentBrowser reads
      // it for the label, the title and the search filter.
      nameInput.value = '   ';

      controller.onComponentSave();

      expect(controller.baseData.name).toBe('Original');
      expect(nameInput.value).toBe('Original');
      expect(nameInput.parentElement.classList.contains('invalid')).toBeTrue();
    });

    it("trims surrounding whitespace from an accepted name", function () {
      nameInput.value = '  Renamed  ';

      controller.onComponentSave();

      expect(controller.baseData.name).toBe('Renamed');
      expect(nameInput.parentElement.classList.contains('invalid')).toBeFalse();
    });

    it("clears the invalid state once a name is supplied again", function () {
      nameInput.value = '';
      controller.onComponentSave();
      expect(nameInput.parentElement.classList.contains('invalid')).toBeTrue();

      nameInput.value = 'Renamed';
      controller.onComponentSave();

      expect(controller.baseData.name).toBe('Renamed');
      expect(nameInput.parentElement.classList.contains('invalid')).toBeFalse();
    });

    it("clears the committed flag when an admin changes the alias", function () {
      aliasInput.value = 'brandNewAlias';
      controller.onComponentSave();
      expect(controller.baseData.alias).toBe('brandNewAlias');
      expect(controller.committed).toBeFalse();
    });

    it("clears the committed flag when an admin changes the alias with hyphens", function () {
      aliasInput.value = 'brand-New-Alias';
      controller.onComponentSave();
      expect(controller.baseData.alias).toBe('brand-New-Alias');
      expect(controller.committed).toBeFalse();
    });

    it("compares the sanitized alias, so illegal characters alone do not clear the flag", function () {
      aliasInput.value = 'original+Alias!';
      controller.onComponentSave();
      expect(aliasInput.value).toBe('originalAlias');
      expect(controller.baseData.alias).toBe('originalAlias');
      expect(controller.committed).toBeTrue();
    });

    it("sanitizes a renamed alias and clears the committed flag", function () {
      aliasInput.value = 'brand new+alias!';
      controller.onComponentSave();
      expect(aliasInput.value).toBe('brandnewalias');
      expect(controller.baseData.alias).toBe('brandnewalias');
      expect(controller.committed).toBeFalse();
    });

    it("does not read the alias input for non-admins", function () {
      controller.isAdmin = false;
      aliasInput.value = 'someoneElsesAlias';
      controller.onComponentSave();
      expect(document.getElementById).not.toHaveBeenCalledWith('componentAlias');
      expect(controller.baseData.alias).toBe('originalAlias');
      expect(controller.committed).toBeTrue();
    });

    it("still saves the other fields for non-admins", function () {
      controller.isAdmin = false;
      nameInput.value = 'Renamed';
      scaleInput.value = '2.5';
      categories.selectedIndex = 2;
      controller.onComponentSave();
      expect(controller.baseData.name).toBe('Renamed');
      expect(controller.baseData.scale).toBe(2.5);
      expect(controller.baseData.category).toBe('trees');
      expect(controller.newComp.sprite.scale.set).toHaveBeenCalledWith(2.5);
    });
  });

  describe("checkExit", function () {
    let controller;
    let exitSpy;
    let exportSpy;
    /** Whether each dialog was still in the page at the moment it closed. */
    let closedWhileAttached;

    /**
     * Stands in for BeerCSS's `ui()` on a dialog. Like BeerCSS, it toggles the
     * dialog on the next animation frame rather than straight away, and at that
     * point needs the dialog still in the page to find its overlay, which is
     * the dialog's previous sibling.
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

    /** Shows the prompt and waits for it to finish opening. */
    async function openPrompt() {
      controller.checkExit();
      await nextFrame();
    }

    beforeEach(function () {
      if (!window.ui) {
        window.ui = () => {};
      }
      closedWhileAttached = [];
      spyOn(window, 'ui').and.callFake(beerUi);
      exitSpy = jasmine.createSpy('exitEditorMode');
      exportSpy = spyOn(EditorController.prototype, 'exportComponent').and.resolveTo(undefined);
      controller = Object.create(EditorController.prototype);
      controller.committed = false;
      controller.layoutController = { exitEditorMode: exitSpy };
    });

    afterEach(function () {
      document.getElementById('editorExitDialog')?.remove();
    });

    it("exits immediately without prompting when the component is committed", function () {
      controller.committed = true;
      controller.checkExit();
      expect(exitSpy).toHaveBeenCalledTimes(1);
      expect(document.getElementById('editorExitDialog')).toBeNull();
    });

    it("shows the unsaved-changes prompt instead of exiting when not committed", function () {
      controller.checkExit();
      const dialog = document.getElementById('editorExitDialog');
      expect(dialog).not.toBeNull();
      expect(dialog.textContent).toContain('You have unsaved changes. Do you want to save before exiting?');
      expect(window.ui).toHaveBeenCalledWith('#editorExitDialog');
      expect(exitSpy).not.toHaveBeenCalled();
      expect(exportSpy).not.toHaveBeenCalled();
    });

    it("exits without saving when the user answers No", async function () {
      await openPrompt();
      document.getElementById('editorExitDialogDiscard').click();
      await nextFrame();
      expect(exportSpy).not.toHaveBeenCalled();
      expect(exitSpy).toHaveBeenCalledTimes(1);
    });

    it("saves first and exits after the export resolves when the user answers Yes", async function () {
      let resolveExport;
      exportSpy.and.returnValue(new Promise((resolve) => { resolveExport = resolve; }));
      await openPrompt();
      document.getElementById('editorExitDialogSave').click();
      await nextFrame();
      expect(exportSpy).toHaveBeenCalledTimes(1);
      expect(exitSpy).not.toHaveBeenCalled();
      resolveExport();
      await Promise.resolve();
      await Promise.resolve();
      expect(exitSpy).toHaveBeenCalledTimes(1);
    });

    it("commits changes made during a pending save before exiting on Yes", async function () {
      // The first call joins a save that started before the latest change, so
      // the change is still unsaved once it settles.
      controller.dirty = true;
      const calls = [];
      exportSpy.and.callFake(() => {
        calls.push(controller.dirty);
        if (calls.length > 1) {
          controller.dirty = false;
        }
        return Promise.resolve();
      });
      await openPrompt();
      document.getElementById('editorExitDialogSave').click();
      await nextFrame();
      for (let i = 0; i < 5; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await Promise.resolve();
      }

      expect(calls).toEqual([true, true]);
      expect(exitSpy).toHaveBeenCalledTimes(1);
    });

    it("stays in the editor when the prompt is dismissed", async function () {
      await openPrompt();
      window.ui('#editorExitDialog');
      await nextFrame();
      expect(exportSpy).not.toHaveBeenCalled();
      expect(exitSpy).not.toHaveBeenCalled();
      expect(document.getElementById('editorExitDialog')).toBeNull();
    });

    ['editorExitDialogDiscard', 'editorExitDialogSave'].forEach((buttonId) => {
      it(`lets the prompt close before leaving the editor (${buttonId})`, async function () {
        // Leaving the editor removes this dialog (EditorController.reset). If
        // that happened before BeerCSS closed it, its overlay would be left
        // covering the page.
        exitSpy.and.callFake(() => document.getElementById('editorExitDialog')?.remove());
        await openPrompt();

        document.getElementById(buttonId).click();
        await nextFrame();
        await Promise.resolve();
        await Promise.resolve();

        expect(exitSpy).toHaveBeenCalledTimes(1);
        expect(closedWhileAttached).toEqual([true]);
      });
    });

    it("replaces a previously opened prompt instead of stacking dialogs", function () {
      controller.checkExit();
      controller.checkExit();
      expect(document.querySelectorAll('#editorExitDialog').length).toBe(1);
    });

    it("prompts when a committed component has been changed since", function () {
      controller.committed = true;
      controller.dirty = true;
      controller.checkExit();
      expect(document.getElementById('editorExitDialog')).not.toBeNull();
      expect(exitSpy).not.toHaveBeenCalled();
    });
  });

  describe("dirty tracking", function () {
    let controller;
    let layoutController;
    let fixture;

    beforeEach(function () {
      spyOn(console, 'log');
      spyOn(window, 'saveAs').and.stub();
      fixture = createEditorDom();
      layoutController = createFakeLayoutController();
      controller = new EditorController(layoutController, false);
      controller.baseData = {
        alias: 'dirtyAlias', name: 'Dirty', category: 'structures', src: '', scale: 1,
        type: 0, make: 0, connections: []
      };
      controller.currentAlias = 'dirtyAlias';
      controller.newComp = { sprite: { scale: { set: () => {} } }, destroy: () => {} };
      document.getElementById('componentScale').value = '1';
      document.getElementById('componentName').value = 'Dirty';
    });

    afterEach(function () {
      fixture.remove();
    });

    it("starts out clean", function () {
      expect(controller.dirty).toBeFalse();
    });

    it("is set by a field change", function () {
      controller.onComponentSave();
      expect(controller.dirty).toBeTrue();
    });

    it("is cleared by a commit", async function () {
      controller.onComponentSave();
      await controller.exportComponent();
      expect(controller.dirty).toBeFalse();
    });

    it("stays set for a change made while a commit is still saving", async function () {
      let releaseSave;
      layoutController.saveMocToCloud.and.returnValue(
        new Promise((resolve) => { releaseSave = resolve; })
      );
      const pending = controller.exportComponent();
      controller.onComponentSave();
      releaseSave(null);
      await pending;
      expect(controller.dirty).toBeTrue();
    });

    it("is cleared by reset", function () {
      controller.onComponentSave();
      controller.reset();
      expect(controller.dirty).toBeFalse();
    });

    it("makes leaving a new MOC that was edited after its commit ask first", async function () {
      if (!window.ui) {
        window.ui = () => {};
      }
      spyOn(window, 'ui').and.stub();
      layoutController.exitEditorMode = jasmine.createSpy('exitEditorMode');
      await controller.exportComponent();
      controller.onComponentSave();

      controller.checkExit();

      expect(document.getElementById('editorExitDialog')).not.toBeNull();
      expect(layoutController.exitEditorMode).not.toHaveBeenCalled();
      document.getElementById('editorExitDialog').remove();
    });
  });

  describe("showExisting", function () {
    const alias = 'mocExisting';
    let controller;
    let layoutController;
    let fixture;
    let texture;
    let asset;
    let createComponentSpy;

    beforeEach(function () {
      spyOn(console, 'log');
      spyOn(window, 'saveAs').and.stub();
      fixture = createEditorDom();
      texture = { width: 32, height: 32, destroy: jasmine.createSpy('destroy') };
      Assets.cache.set(alias, texture);
      // A real Component needs a live renderer and layout layer.
      createComponentSpy = spyOn(EditorController.prototype, '_createEditorComponent')
        .and.callFake(function () {
          this.newComp = {
            baseData: this.baseData,
            connections: [],
            sprite: { scale: { set: () => {} } },
            destroy: jasmine.createSpy('destroy'),
          };
        });
      asset = {
        alias,
        name: 'My Castle',
        category: 'structures',
        src: '',
        scale: 2,
        type: 'track',
        make: 0,
        connections: [],
        mine: 1,
        mocId: 'abc123',
        onbp: 0xC91A09,
        image: document.createElement('img'),
      };
      layoutController = createFakeLayoutController();
      layoutController.categories = new Map([
        ['9V', '9V'], ['structures', 'Structures'], ['mine', 'My MOCs'],
      ]);
      layoutController.trackData = { bundles: [{ assets: [asset] }] };
      layoutController.exitEditorMode = jasmine.createSpy('exitEditorMode');
      controller = new EditorController(layoutController, false);
    });

    afterEach(function () {
      controller.reset();
      Assets.cache.remove(alias);
      fixture.remove();
      document.getElementById('editorExitDialog')?.remove();
    });

    it("fills the form from the MOC", function () {
      controller.showExisting(asset, texture);

      expect(document.getElementById('componentName').value).toBe('My Castle');
      expect(document.getElementById('componentCategories').value).toBe('structures');
      expect(document.getElementById('componentScale').value).toBe('2');
      expect(document.getElementById('componentBaseplateField').classList.contains('hidden'))
        .toBeFalse();
      expect(document.getElementById('componentBaseplateToggle').checked).toBeTrue();
      expect(document.getElementById('componentBaseplateColorField').classList.contains('hidden'))
        .toBeFalse();
      expect(document.getElementById('componentBaseplateColor').value.toUpperCase())
        .toBe('#C91A09');
      expect(document.getElementById('componentEditor').classList.contains('hidden')).toBeFalse();
    });

    it("hides the baseplate fields for a MOC that is not a structure", function () {
      asset.category = '9V';
      delete asset.onbp;

      controller.showExisting(asset, texture);

      expect(document.getElementById('componentCategories').value).toBe('9V');
      expect(document.getElementById('componentBaseplateField').classList.contains('hidden'))
        .toBeTrue();
      expect(document.getElementById('componentBaseplateToggle').checked).toBeFalse();
    });

    it("skips the size prompt and builds the component from a copy of the MOC", function () {
      controller.showExisting(asset, texture);

      expect(document.getElementById('editorSizeDialog')).toBeNull();
      expect(createComponentSpy).toHaveBeenCalledTimes(1);
      expect(controller.newComp.baseData).not.toBe(asset);
      expect(controller.newComp.baseData.alias).toBe(alias);
      expect(controller.newComp.baseData.image).toBe(texture);
    });

    it("starts committed to the MOC's own alias, and clean", function () {
      controller.showExisting(asset, texture);

      expect(controller.committed).toBeTrue();
      expect(controller.currentAlias).toBe(alias);
      expect(controller.editingExisting).toBeTrue();
      expect(controller.dirty).toBeFalse();
    });

    it("hides the alias and scale fields even for admins", function () {
      controller.isAdmin = true;

      controller.showExisting(asset, texture);

      expect(document.getElementById('componentAliasField').classList.contains('hidden'))
        .toBeTrue();
      expect(document.getElementById('componentScaleField').classList.contains('hidden'))
        .toBeTrue();
      expect(document.getElementById('componentEditorConnections').classList.contains('hidden'))
        .toBeFalse();
    });

    // Connection editing is not part of the first MOC release.
    it("never shows the connections or the Test button to anyone else", function () {
      controller.showExisting(asset, texture);

      expect(document.getElementById('componentEditorConnections').classList.contains('hidden'))
        .toBeTrue();
      expect(document.getElementById('componentEditorTest').classList.contains('hidden'))
        .toBeTrue();
    });

    it("leaves the MOC itself untouched until the change is committed", function () {
      controller.showExisting(asset, texture);
      document.getElementById('componentName').value = 'Renamed';

      controller.onComponentSave();

      expect(controller.baseData.name).toBe('Renamed');
      expect(asset.name).toBe('My Castle');
    });

    it("commits a change onto the same MOC rather than adding another", async function () {
      controller.showExisting(asset, texture);
      document.getElementById('componentName').value = 'Renamed';
      controller.onComponentSave();

      await controller.exportComponent();

      const assets = layoutController.trackData.bundles[0].assets;
      expect(assets.length).toBe(1);
      expect(assets[0]).toBe(asset);
      expect(asset.name).toBe('Renamed');
      expect(asset.mocId).toBe('abc123');
      expect(layoutController.createComponentBrowser).toHaveBeenCalled();
    });

    it("clears the baseplate when the category stops being structures", async function () {
      controller.showExisting(asset, texture);
      document.getElementById('componentCategories').value = '9V';
      controller.onComponentSave();

      await controller.exportComponent();

      expect(asset.category).toBe('9V');
      expect(asset.onbp).toBeUndefined();
    });

    it("saves the change to the cloud for a cloud MOC", async function () {
      controller.showExisting(asset, texture);
      controller.onComponentSave();

      await controller.exportComponent();

      expect(layoutController.saveMocToCloud).toHaveBeenCalledWith(alias);
    });

    it("keeps a local-only MOC out of the cloud", async function () {
      delete asset.mocId;
      controller.showExisting(asset, texture);
      document.getElementById('componentName').value = 'Renamed';
      controller.onComponentSave();

      await controller.exportComponent();

      expect(layoutController.saveMocToCloud).not.toHaveBeenCalled();
      expect(asset.name).toBe('Renamed');
      expect(asset.alias).toBe(alias);
    });

    it("does not destroy the MOC's texture when the editor is reset", function () {
      controller.showExisting(asset, texture);

      controller.reset();

      expect(texture.destroy).not.toHaveBeenCalled();
      expect(Assets.cache.get(alias)).toBe(texture);
      expect(controller.editingExisting).toBeFalse();
    });

    it("exits without asking when nothing was changed", function () {
      controller.showExisting(asset, texture);

      controller.checkExit();

      expect(layoutController.exitEditorMode).toHaveBeenCalledTimes(1);
      expect(document.getElementById('editorExitDialog')).toBeNull();
    });

    it("asks before exiting with an uncommitted change", function () {
      if (!window.ui) {
        window.ui = () => {};
      }
      spyOn(window, 'ui').and.stub();
      controller.showExisting(asset, texture);
      controller.onComponentSave();

      controller.checkExit();

      expect(document.getElementById('editorExitDialog')).not.toBeNull();
      expect(layoutController.exitEditorMode).not.toHaveBeenCalled();
    });

    it("exits without asking once the change is committed", async function () {
      controller.showExisting(asset, texture);
      controller.onComponentSave();
      await controller.exportComponent();

      controller.checkExit();

      expect(layoutController.exitEditorMode).toHaveBeenCalledTimes(1);
    });
  });

  describe("showRendered", function () {
    const alias = 'newComponentRendered';
    let controller;
    let layoutController;
    let fixture;
    let texture;
    let setSizeSpy;

    beforeEach(function () {
      spyOn(console, 'log');
      spyOn(window, 'saveAs').and.stub();
      fixture = createEditorDom();
      texture = { width: 64, height: 32, destroy: jasmine.createSpy('destroy') };
      setSizeSpy = jasmine.createSpy('setSize');
      // A real Component needs a live renderer and layout layer.
      spyOn(EditorController.prototype, '_createEditorComponent')
        .and.callFake(function () {
          const sprite = { scale: { x: 1 } };
          setSizeSpy.and.callFake((width) => {
            sprite.scale.x = width / texture.width;
          });
          sprite.setSize = setSizeSpy;
          this.newComp = {
            baseData: this.baseData,
            connections: [],
            sprite,
            destroy: jasmine.createSpy('destroy'),
          };
        });
      layoutController = createFakeLayoutController();
      layoutController.exitEditorMode = jasmine.createSpy('exitEditorMode');
      controller = new EditorController(layoutController, false);
      controller.currentAlias = alias;
      controller.baseData.alias = alias;
    });

    afterEach(function () {
      controller.reset();
      Assets.cache.remove(alias);
      fixture.remove();
      document.getElementById('editorSizeDialog')?.remove();
    });

    it("opens the editor at the given size without a size prompt", function () {
      controller.showRendered(texture, 64, 32);

      expect(document.getElementById('editorSizeDialog')).toBeNull();
      expect(setSizeSpy).toHaveBeenCalledOnceWith(64, 32);
      expect(controller.baseData.width).toBe(64);
      expect(controller.baseData.height).toBe(32);
      expect(controller.baseData.image).toBe(texture);
      expect(document.getElementById('componentEditor').classList.contains('hidden')).toBeFalse();
    });

    it("caches the texture under the new MOC's alias", function () {
      controller.showRendered(texture, 64, 32);

      expect(controller.texture).toBe(texture);
      expect(Assets.cache.get(alias)).toBe(texture);
    });

    it("works out the scale from the texture's pixel size", function () {
      controller.showRendered(texture, 128, 64);

      expect(controller.baseData.scale).toBe(2);
      expect(document.getElementById('componentScale').value).toBe('2');
    });

    it("leaves the texture uncommitted, so cancelling destroys it", function () {
      controller.showRendered(texture, 64, 32);

      controller.reset();

      expect(texture.destroy).toHaveBeenCalled();
      expect(Assets.cache.has(alias)).toBeFalse();
    });
  });

  describe("cropping a new image", function () {
    const alias = 'newComponentCropped';
    let controller;
    let layoutController;
    let fixture;
    let finishCrop;

    beforeEach(function () {
      spyOn(console, 'log');
      fixture = createEditorDom();
      // A real Component needs a live renderer and layout layer.
      spyOn(EditorController.prototype, '_createEditorComponent')
        .and.callFake(function () {
          this.newComp = {
            baseData: this.baseData,
            connections: [],
            sprite: { scale: { x: 1 }, setSize: () => {} },
            destroy: () => {},
          };
        });
      if (!window.ui) {
        window.ui = () => {};
      }
      spyOn(window, 'ui').and.stub();
      // Stands in for the dialog, which needs a real renderer; the crop
      // controller's own specs cover what cancel() does to it.
      spyOn(ImageCropController.prototype, 'show').and.callFake(
        () => new Promise((resolve) => { finishCrop = resolve; }),
      );
      spyOn(ImageCropController.prototype, 'cancel').and.callFake(() => finishCrop(null));
      layoutController = createFakeLayoutController();
      layoutController.exitEditorMode = jasmine.createSpy('exitEditorMode');
      controller = new EditorController(layoutController, false);
      controller.currentAlias = alias;
      controller.baseData.alias = alias;
    });

    afterEach(function () {
      try {
        controller?.reset();
      } finally {
        // Even when setup failed part way, so its DOM cannot reach later specs.
        Assets.cache.remove(alias);
        fixture.remove();
        document.getElementById('editorSizeDialog')?.remove();
      }
    });

    const settled = () => new Promise((resolve) => { setTimeout(resolve, 0); });

    /** Asks for a 4x2 stud MOC from a square image, then waits for the crop. */
    async function startCrop() {
      controller.show({ width: 32, height: 32, destroy: () => {} });
      document.getElementById('editorSizeWidth').value = '4';
      document.getElementById('editorSizeHeight').value = '2';
      document.getElementById('editorSizeDialogConfirm').click();
      for (let i = 0; i < 100 && !ImageCropController.prototype.show.calls.any(); i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await settled();
      }
      expect(ImageCropController.prototype.show).toHaveBeenCalled();
    }

    it("leaves the editor when the crop is cancelled", async function () {
      await startCrop();

      finishCrop(null);
      await settled();

      expect(layoutController.exitEditorMode).toHaveBeenCalledTimes(1);
    });

    it('starts only one crop when Confirm is activated twice', async () => {
      await startCrop();
      const confirm = document.getElementById('editorSizeDialogConfirm');

      confirm.click();
      document.getElementById('editorSizeWidth')
        .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
      // A second crop would start after the crop module's dynamic import resolves.
      for (let i = 0; i < 20; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await settled();
      }

      expect(ImageCropController.prototype.show).toHaveBeenCalledTimes(1);
      expect(confirm.disabled).toBeTrue();
      finishCrop({ width: 64, height: 32, destroy: () => {} });
      await settled();
      expect(layoutController.exitEditorMode).not.toHaveBeenCalled();
      expect(document.getElementById('componentEditor').classList.contains('hidden')).toBeFalse();
    });

    /** Asks for a 4x2 stud MOC from a square image, without confirming yet. */
    function openSizeDialog() {
      controller.show({ width: 32, height: 32, destroy: () => {} });
      document.getElementById('editorSizeWidth').value = '4';
      document.getElementById('editorSizeHeight').value = '2';
    }

    /** Waits past the crop module's dynamic import, after which a second crop would start. */
    async function waitForCropImports() {
      for (let i = 0; i < 20; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await settled();
      }
    }

    /** Finishes the crop and checks the user ended up in the editor, not stranded. */
    async function expectOneCropAndTheEditor() {
      expect(ImageCropController.prototype.show).toHaveBeenCalledTimes(1);
      finishCrop({ width: 64, height: 32, destroy: () => {} });
      await settled();
      expect(layoutController.exitEditorMode).not.toHaveBeenCalled();
      expect(document.getElementById('componentEditor').classList.contains('hidden')).toBeFalse();
    }

    it('disables Confirm at once, so a quick second click does nothing', async () => {
      openSizeDialog();
      const confirm = document.getElementById('editorSizeDialogConfirm');

      confirm.click();
      // Before anything awaits: a second click can land straight after the first.
      expect(confirm.disabled).toBeTrue();
      confirm.click();
      await waitForCropImports();

      await expectOneCropAndTheEditor();
    });

    it('starts only one crop when Enter is pressed twice quickly', async () => {
      openSizeDialog();
      const width = document.getElementById('editorSizeWidth');
      const pressEnter = () => width.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      );

      pressEnter();
      pressEnter();
      await waitForCropImports();

      await expectOneCropAndTheEditor();
    });

    it("cancels the crop when the editor is reset", async function () {
      await startCrop();

      controller.reset();

      expect(ImageCropController.prototype.cancel).toHaveBeenCalledTimes(1);
    });

    it("does not leave the editor a second time for a crop its reset cancelled", async function () {
      await startCrop();

      controller.reset();
      await settled();

      expect(layoutController.exitEditorMode).not.toHaveBeenCalled();
      expect(document.getElementById('componentEditor').classList.contains('hidden')).toBeTrue();
    });
  });

  describe("dialog overlays", function () {
    let controller;
    let layoutController;
    let fixture;
    let overlaysBefore;

    /**
     * Stands in for BeerCSS 4.0.19's `ui()` on a dialog. Like BeerCSS, it reuses
     * the overlay just before the dialog, or inserts one there, and on close
     * only deactivates it: BeerCSS never removes an overlay. It skips the 90 ms
     * BeerCSS waits after inserting one.
     */
    function beerUi(selector) {
      const dialog = document.querySelector(selector);
      if (!dialog) {
        return;
      }
      let overlay = dialog.previousElementSibling;
      if (!overlay?.classList.contains('overlay')) {
        overlay = document.createElement('div');
        overlay.className = 'overlay';
        dialog.before(overlay);
      }
      if (dialog.open) {
        overlay.classList.remove('active');
        dialog.close();
      } else {
        overlay.classList.add('active');
        dialog.show();
      }
    }

    /** Overlays added to the page since the spec started. */
    const strayOverlays = () => (
      document.querySelectorAll('body > .overlay').length - overlaysBefore
    );

    /** Resolves once the dialog's close event (queued by `close()`) has run. */
    const closed = (dialog) => new Promise((resolve) => {
      dialog.addEventListener('close', resolve, { once: true });
    });

    /** Closes the dialog the way BeerCSS does and waits for it to close. */
    async function closeWithUi(id) {
      const dialog = document.getElementById(id);
      const done = closed(dialog);
      window.ui(`#${id}`);
      await done;
    }

    beforeEach(function () {
      if (!window.ui) {
        window.ui = () => {};
      }
      spyOn(window, 'ui').and.callFake(beerUi);
      spyOn(console, 'log');
      // A real Component needs a live renderer and layout layer.
      spyOn(EditorController.prototype, '_createEditorComponent')
        .and.callFake(function () {
          this.newComp = {
            baseData: this.baseData,
            connections: [],
            sprite: { scale: { x: 1 }, setSize: () => {} },
            destroy: () => {},
          };
        });
      spyOn(EditorController.prototype, 'exportComponent').and.resolveTo(undefined);
      fixture = createEditorDom();
      layoutController = createFakeLayoutController();
      layoutController.exitEditorMode = jasmine.createSpy('exitEditorMode');
      controller = new EditorController(layoutController, false);
      overlaysBefore = document.querySelectorAll('body > .overlay').length;
    });

    afterEach(function () {
      try {
        controller.reset();
      } finally {
        fixture.remove();
        ['editorSizeDialog', 'editorExitDialog'].forEach((id) => {
          const dialog = document.getElementById(id);
          if (dialog?.previousElementSibling?.classList.contains('overlay')) {
            dialog.previousElementSibling.remove();
          }
          dialog?.remove();
        });
      }
    });

    describe("size dialog", function () {
      it("opens over an active overlay", function () {
        controller.show(null);

        const dialog = document.getElementById('editorSizeDialog');
        expect(dialog.open).toBeTrue();
        expect(dialog.previousElementSibling.classList).toContain('overlay');
        expect(dialog.previousElementSibling.classList).toContain('active');
      });

      it("leaves no overlay after being canceled again and again", async function () {
        for (let i = 1; i <= 3; i += 1) {
          controller.show(null);
          expect(document.getElementById('editorSizeDialog').open).toBeTrue();
          // eslint-disable-next-line no-await-in-loop
          await closeWithUi('editorSizeDialog');
          expect(document.getElementById('editorSizeDialog')).toBeNull();
          expect(layoutController.exitEditorMode).toHaveBeenCalledTimes(i);
        }

        expect(strayOverlays()).toBe(0);
      });

      it("leaves no overlay after Confirm, and shows the editor", async function () {
        controller.show(null);
        const dialog = document.getElementById('editorSizeDialog');
        const done = closed(dialog);
        document.getElementById('editorSizeWidth').value = '4';
        document.getElementById('editorSizeHeight').value = '2';

        document.getElementById('editorSizeDialogConfirm').click();
        await done;

        expect(dialog.isConnected).toBeFalse();
        expect(strayOverlays()).toBe(0);
        expect(layoutController.exitEditorMode).not.toHaveBeenCalled();
        expect(document.getElementById('componentEditor').classList.contains('hidden')).toBeFalse();
      });

      it("takes the old dialog's overlay with it when shown again while open", async function () {
        controller.show(null);
        controller.show(null);

        expect(document.querySelectorAll('#editorSizeDialog').length).toBe(1);
        expect(strayOverlays()).toBe(1);
        expect(document.getElementById('editorSizeDialog').previousElementSibling.classList)
          .toContain('active');

        await closeWithUi('editorSizeDialog');
        expect(strayOverlays()).toBe(0);
      });

      it("takes its overlay with it when reset() removes it while open", function () {
        controller.show(null);

        controller.reset();

        expect(document.getElementById('editorSizeDialog')).toBeNull();
        expect(strayOverlays()).toBe(0);
      });
    });

    describe("unsaved-changes dialog", function () {
      beforeEach(function () {
        controller.committed = false;
      });

      it("leaves no overlay after being dismissed again and again", async function () {
        for (let i = 0; i < 3; i += 1) {
          controller.checkExit();
          expect(document.getElementById('editorExitDialog').open).toBeTrue();
          // eslint-disable-next-line no-await-in-loop
          await closeWithUi('editorExitDialog');
          expect(document.getElementById('editorExitDialog')).toBeNull();
        }

        expect(strayOverlays()).toBe(0);
        expect(layoutController.exitEditorMode).not.toHaveBeenCalled();
      });

      ['editorExitDialogDiscard', 'editorExitDialogSave'].forEach((buttonId) => {
        it(`leaves no overlay after ${buttonId}, and exits the editor`, async function () {
          controller.checkExit();
          const done = closed(document.getElementById('editorExitDialog'));

          document.getElementById(buttonId).click();
          await done;
          await Promise.resolve();
          await Promise.resolve();

          expect(document.getElementById('editorExitDialog')).toBeNull();
          expect(strayOverlays()).toBe(0);
          expect(layoutController.exitEditorMode).toHaveBeenCalledTimes(1);
        });
      });

      it("takes the old prompt's overlay with it when prompting again", async function () {
        controller.checkExit();
        controller.checkExit();

        expect(document.querySelectorAll('#editorExitDialog').length).toBe(1);
        expect(strayOverlays()).toBe(1);

        await closeWithUi('editorExitDialog');
        expect(strayOverlays()).toBe(0);
      });

      it("takes its overlay with it when reset() removes it while open", function () {
        controller.checkExit();

        controller.reset();

        expect(document.getElementById('editorExitDialog')).toBeNull();
        expect(strayOverlays()).toBe(0);
      });
    });
  });
});
