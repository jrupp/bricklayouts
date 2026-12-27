/*!
 * Copyright (c) 2026 BrickLayouts. All rights reserved.
 */

import { Assets, Color, FederatedPointerEvent, Texture } from '../pixi.mjs';
import { LayoutController, DataTypes, TrackData } from "./layoutController.js";
import { Component, ColorNameToHex } from "../model/component.js";
import { Connection } from "../model/connection.js";
import { PolarVector } from '../model/polarVector.js';
import { Pose } from '../model/pose.js';
import { aspectMatches } from '../utils/imageValidation.js';
import { showSnackbar } from '../utils/snackbar.js';
import '../FileSaver.min.js';

/**
 * @module editorController
 */

/**
 * Clears the blank-name error on the component name field. The paths that
 * repopulate the input from baseData are always writing a name that came from
 * somewhere valid, so any error still showing belongs to an edit the user has
 * since abandoned.
 */
function clearComponentNameError() {
  const nameInput = document.getElementById('componentName');
  if (nameInput?.parentElement) {
    nameInput.parentElement.classList.remove('invalid');
  }
  const nameError = document.getElementById('componentNameError');
  if (nameError) {
    nameError.innerText = '';
  }
}

/**
 * @class EditorController
 */
export class EditorController {
  static UNIT_MULTIPLIERS = {
    studs: 16,
    inches: 51.2,
    feet: 614.4,
    centimeters: 20,
    millimeters: 2
  };

  /**
   * The crop selector on screen, or null. reset() cancels it, and a crop that
   * settles after a reset is ignored rather than acted on.
   * @type {?import('./imageCropController.js').ImageCropController}
   */
  #crop = null;

  /**
   * The in-flight exportComponent() call, or null when none is running. Keeps a
   * second commit from starting while the first is still saving to the cloud.
   * @type {?Promise<void>}
   */
  #exporting = null;

  /**
   * Counts editor sessions: reset() moves it on. A commit still saving when the
   * editor is left compares it to tell that its session has gone.
   * @type {number}
   */
  #session = 0;

  /**
   * @param {LayoutController} layoutController
   * @param {boolean} [isAdmin=false]
   */
  constructor(layoutController, isAdmin=false) {
    /** @type {LayoutController} */
    this.layoutController = layoutController;
    /** @type {boolean} */
    this.isAdmin = isAdmin;
    /** @type {?Texture} */
    this.texture = null;
    /** @type {?Component} */
    this.newComp = null;

    /** @type {TrackData} */
    this.baseData = EditorController.#defaultBaseData();
    /**
     * Copies of the component being used for testing
     * @type {Array<Component>}
     */
    this.testComps = new Array();

    /**
     * PixiJS Assets alias for the currently loaded texture, so it can be
     * removed from the cache on reset. Set by LayoutController after a
     * successful upload.
     * @type {?string}
     */
    this.currentAlias = null;

    /**
     * True once the current baseData/texture has been handed off to
     * LayoutController via exportComponent. While set, reset() and
     * setTexture() must not destroy or replace the cached texture, since the
     * committed track now owns it.
     * @type {boolean}
     */
    this.committed = false;

    /**
     * True when the editor was opened on an existing MOC (see showExisting)
     * rather than on a newly uploaded image.
     * @type {boolean}
     */
    this.editingExisting = false;

    /**
     * True when the component has been changed since it was opened or last
     * committed. Decides whether leaving the editor asks to save first.
     * @type {boolean}
     */
    this.dirty = false;

    this.#bindEditorEvents();
  }

  /**
   * Removes a dialog this controller built, with the overlay BeerCSS put just
   * before it. BeerCSS only deactivates that overlay on close, and finds it
   * again only as the dialog's previous sibling, so removing the dialog alone
   * leaves the overlay in the page (and still covering it if the dialog was open).
   * @param {HTMLDialogElement|null} dialog
   */
  static #removeDialog(dialog) {
    if (!dialog) return;
    const overlay = dialog.previousElementSibling;
    if (overlay?.classList.contains('overlay')) overlay.remove();
    dialog.remove();
  }

  static #defaultBaseData() {
    return {
      alias: 'newComponent',
      name: 'New Component',
      category: 'structures',
      src: '',
      image: null,
      scale: 1.0,
      make: 0,
      type: DataTypes.TRACK,
      connections: [],
      mine: 1
    };
  }

  #bindEditorEvents() {
    document.getElementById('connectionEditorClose').addEventListener('click', () => {
      let editor = document.getElementById('connectionEditor');
      editor.classList.add('hidden');
      editor.setAttribute('data-connection', '-1');
    });
    document.getElementById('connectionEditorRefresh').addEventListener('click', this.onEditConnectionRefresh.bind(this));
    let boundTrigger = this.onEditConnectionSave.bind(this);
    document.getElementById('connectionType').addEventListener('change', boundTrigger);
    document.getElementById('connectionType').addEventListener('keydown', (event) => { event.stopPropagation(); });
    document.getElementById('connectionNext').addEventListener('change', boundTrigger);
    document.getElementById('connectionNext').addEventListener('keydown', (event) => { event.stopPropagation(); });
    document.getElementById('connectionExitAngle').addEventListener('change', boundTrigger);
    document.getElementById('connectionExitAngle').addEventListener('keydown', (event) => { event.stopPropagation(); });
    document.getElementById('connectionAngle').addEventListener('change', boundTrigger);
    document.getElementById('connectionAngle').addEventListener('keydown', (event) => { event.stopPropagation(); });
    document.getElementById('connectionAngleLock').addEventListener('change', (event) => {
      document.getElementById('connectionAngle').readOnly = event.currentTarget.checked;
    });
    document.getElementById('connectionMagnitude').addEventListener('change', boundTrigger);
    document.getElementById('connectionMagnitude').addEventListener('keydown', (event) => { event.stopPropagation(); });
    document.getElementById('connectionMagnitudeLock').addEventListener('change', (event) => {
      document.getElementById('connectionMagnitude').readOnly = event.currentTarget.checked;
    });
    let boundSave = this.onComponentSave.bind(this);
    document.getElementById('componentAlias').addEventListener('change', boundSave);
    document.getElementById('componentAlias').addEventListener('keydown', (event) => { event.stopPropagation(); });
    document.getElementById('componentName').addEventListener('change', boundSave);
    document.getElementById('componentName').addEventListener('keydown', (event) => { event.stopPropagation(); });
    const editorCategories = EditorController.editorCategories(this.layoutController.categories);
    editorCategories.forEach(([key, category]) => {
      let option = document.createElement('option');
      option.value = key;
      option.title = category;
      const label = document.createElement('span');
      label.className = 'label';
      label.textContent = category;
      option.appendChild(label);
      if (key === this.baseData.category) {
        option.selected = true;
      }
      document.getElementById('componentCategories').appendChild(option);
    });
    document.getElementById('componentBaseplateField')
      .classList.toggle('hidden', this.baseData.category !== 'structures');
    document.getElementById('componentCategories').addEventListener('change', (event) => {
      if (event.currentTarget.value === 'structures') {
        document.getElementById('componentBaseplateField').classList.remove('hidden');
      } else {
        document.getElementById('componentBaseplateField').classList.add('hidden');
        document.getElementById('componentBaseplateColorField').classList.add('hidden');
      }
      this.onComponentSave();
    });
    document.getElementById('componentCategories').addEventListener('keydown', (event) => { event.stopPropagation(); });
    document.getElementById('componentBaseplateToggle').addEventListener('change', (event) => {
      if (event.currentTarget.checked) {
        const colorSelect = document.getElementById('componentBaseplateColor');
        if (colorSelect.options.length > 0) {
          colorSelect.selectedIndex = 0;
        }
        document.getElementById('componentBaseplateColorField').classList.remove('hidden');
      } else {
        document.getElementById('componentBaseplateColorField').classList.add('hidden');
      }
      this.onComponentSave();
    });
    document.getElementById('componentBaseplateToggle').addEventListener('keydown', (event) => { event.stopPropagation(); });
    Object.entries(ColorNameToHex).forEach(([colorName, colorHex]) => {
      let menuItem = document.createElement('option');
      menuItem.value = colorHex;
      menuItem.title = colorName;
      menuItem.innerText = colorName.split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
      document.getElementById('componentBaseplateColor').appendChild(menuItem);
    });
    document.getElementById('componentBaseplateColor').addEventListener('change', boundSave);
    document.getElementById('componentBaseplateColor').addEventListener('keydown', (event) => { event.stopPropagation(); });
    document.getElementById('componentScale').addEventListener('change', boundSave);
    document.getElementById('componentScale').addEventListener('keydown', (event) => { event.stopPropagation(); });
    document.getElementById('componentEditorConnectionsAdd').addEventListener('click', () => {
      let connection = { type: 0, vector:new PolarVector(), next: 0 };
      this.baseData.connections.push(connection);
      let newConnection = new Connection(this.newComp, connection.vector, connection.type, this.newComp.connections.length, connection.next);
      this.newComp.connections.push(newConnection);
      this.#wireConnection(newConnection);
      this.dirty = true;
      this.updateConnections();
      document.getElementById('componentEditorTest').removeAttribute('disabled');
    });
    let connectionsList = document.getElementById('componentEditorConnectionsList');
    connectionsList.addEventListener('slip:beforeswipe', function(e){e.preventDefault();}, false);
    connectionsList.addEventListener('slip:beforewait', function(e){
      if (e.target.className.indexOf('instant') > -1) e.preventDefault();
    }, false);
    connectionsList.addEventListener('slip:reorder', function(e){
      e.target.parentNode.insertBefore(e.target, e.detail.insertBefore);
      document.getElementById('connectionEditor').classList.add('hidden');
      // TODO: Reorder the connections in the baseData
      return false;
    }, false);
    new Slip(connectionsList);
    document.getElementById('componentEditorTest').addEventListener('click', () => {
      if (this.testComps.length > 0) {
        this.testComps.forEach((comp) => {
          comp.destroy();
        });
        this.testComps.length = 0;
      } else {
        this.newComp.connections.forEach((connection) => {
          let tempComp = Component.fromConnection(this.baseData, connection, this.layoutController.currentLayer);
          this.testComps.push(tempComp);
          this.layoutController.currentLayer.addChild(tempComp);
        });
      }
    });
    document.getElementById('componentEditorExport').addEventListener('click', this.exportComponent.bind(this));
    document.getElementById('componentEditorExit')?.addEventListener('click', this.checkExit.bind(this));
    document.getElementById('componentEditorClose')?.addEventListener('click', this.checkExit.bind(this));
  }

  /**
   * Makes a connection's circle draggable so its position can be edited.
   * @param {Connection} connection
   */
  #wireConnection(connection) {
    connection.circle.eventMode = 'static';
    connection.circle.on('pointerdown', /** @param {FederatedPointerEvent} event */(event) => {
      event.stopPropagation();
      this.onDragStart(event, connection);
    }).on('pointerup', this.onDragEnd, this);
  }

  /**
   * Copies base data deeply enough that editing one copy cannot change the
   * other: the connection vectors are the only nested values that get mutated.
   * @param {TrackData} baseData
   * @returns {TrackData}
   */
  static #copyBaseData(baseData) {
    return {
      ...baseData,
      connections: (baseData.connections ?? []).map((c) => ({
        ...c,
        vector: new PolarVector(c.vector.magnitude, c.vector.angle, c.vector.exitAngle)
      }))
    };
  }

  /**
   * Displays the editor with the given texture. Always prompts the user
   * for component size and units first, then creates the component at that
   * scale.
   * @param {Texture} texture
   */
  show(texture) {
    this.setTexture(texture);
    this.#showSizeDialog();
  }

  /**
   * Displays the editor with a texture whose size is already known, such as one
   * rendered from components on the layout, so there is no size prompt or crop.
   * @param {Texture} texture
   * @param {number} width Width in world units (16 per stud)
   * @param {number} height Height in world units (16 per stud)
   */
  showRendered(texture, width, height) {
    this.setTexture(texture);
    this.#showEditor(width, height);
  }

  /**
   * Displays the editor on an existing MOC. Its image and size cannot change,
   * so there is no size prompt; the editor works on a copy of the base data,
   * which only reaches the MOC itself when the user commits.
   *
   * The MOC starts out committed: its texture already belongs to the MOC, so
   * reset() must not destroy it, and committing updates the MOC in place
   * rather than adding a new one.
   * @param {TrackData} baseData The MOC's base data, as registered in the browser
   * @param {Texture} texture The MOC's texture
   */
  showExisting(baseData, texture) {
    this.texture = texture;
    this.currentAlias = baseData.alias;
    this.committed = true;
    this.editingExisting = true;
    this.dirty = false;
    this.baseData = { ...EditorController.#copyBaseData(baseData), image: texture };

    this._createEditorComponent();
    this.newComp.connections.forEach((connection) => this.#wireConnection(connection));

    document.getElementById('componentScale').value = this.baseData.scale;
    document.getElementById('componentAlias').value = this.baseData.alias;
    document.getElementById('componentName').value = this.baseData.name;
    clearComponentNameError();
    const categories = document.getElementById('componentCategories');
    const categoryIdx = Array.from(categories.options)
      .findIndex((o) => o.value === this.baseData.category);
    categories.selectedIndex = categoryIdx >= 0 ? categoryIdx : 0;
    const isStructure = this.baseData.category === 'structures';
    const onBaseplate = isStructure && this.baseData.onbp !== undefined;
    document.getElementById('componentBaseplateField').classList.toggle('hidden', !isStructure);
    document.getElementById('componentBaseplateToggle').checked = onBaseplate;
    document.getElementById('componentBaseplateColorField')
      .classList.toggle('hidden', !onBaseplate);
    const bpColor = document.getElementById('componentBaseplateColor');
    if (bpColor.options.length > 0) {
      const colorIdx = onBaseplate
        ? Array.from(bpColor.options)
          .findIndex((o) => parseInt(o.value.slice(1), 16) === this.baseData.onbp)
        : -1;
      bpColor.selectedIndex = colorIdx >= 0 ? colorIdx : 0;
    }

    this.#showPanel();
  }

  /**
   * Leaves editor mode, first offering to save when the current component has
   * not been committed yet, or has been changed since it was. Dismissing the
   * dialog keeps the editor open.
   */
  checkExit() {
    if (this.committed && !this.dirty) {
      this.layoutController.exitEditorMode();
      return;
    }

    EditorController.#removeDialog(document.getElementById('editorExitDialog'));
    const dialog = document.createElement('dialog');
    dialog.className = 'no-padding border large-width surface-container-high small-round';
    dialog.id = 'editorExitDialog';
    dialog.innerHTML = `
      <div>
        <header class="fill top-round small-round small-padding right-padding" style="min-block-size: 3.2rem;">
          <nav>
            <h6 class="max">Unsaved Changes</h6>
            <button class="circle medium transparent" data-ui="#editorExitDialog">
              <i class="medium bold">close</i>
            </button>
          </nav>
        </header>
        <div class="small-padding horizontal-padding extra-text center-align">
          <p>You have unsaved changes. Do you want to save before exiting?</p>
        </div>
        <hr>
        <nav class="no-padding no-space no-margin">
          <button class="no-round max extra-text left-button primary-text" id="editorExitDialogSave"><span>Yes</span></button>
          <button class="no-round max extra-text right-button error" id="editorExitDialogDiscard"><span>No</span></button>
        </nav>
      </div>
    `;
    document.body.appendChild(dialog);

    let choice = null;
    dialog.addEventListener('close', () => {
      EditorController.#removeDialog(dialog);
      if (choice === 'save') {
        // A commit already saving is joined, and it predates any change made
        // since it started, so those changes are committed once it has settled.
        this.exportComponent()
          .then(() => (this.dirty ? this.exportComponent() : undefined))
          .then(() => this.layoutController.exitEditorMode());
      } else if (choice === 'discard') {
        this.layoutController.exitEditorMode();
      }
    });

    const closeDialog = () => ui('#editorExitDialog');

    dialog.querySelector('#editorExitDialogSave').addEventListener('click', () => {
      choice = 'save';
      closeDialog();
    });
    dialog.querySelector('#editorExitDialogDiscard').addEventListener('click', () => {
      choice = 'discard';
      closeDialog();
    });

    ui('#editorExitDialog');
  }

  /**
   * Replaces the editor's current texture and keeps the Assets cache entry
   * for `currentAlias` in sync. Downstream Component construction reads the
   * texture from `Assets.get(alias)`, so failing to update the cache after a
   * crop leaves the component rendering the pre-crop image.
   *
   * Once the current baseData has been committed via exportComponent, the
   * cached texture belongs to that committed track and must not be replaced.
   * @param {Texture} texture
   */
  setTexture(texture) {
    this.texture = texture;
    if (this.currentAlias && texture && !this.committed) {
      Assets.cache.remove(this.currentAlias);
      Assets.cache.set(this.currentAlias, texture);
    }
  }

  /**
   * Clears editor state so the controller can be re-used for a fresh
   * component without reloading the page. Destroys any live PixiJS objects,
   * unloads the current texture from the Assets cache, and removes any
   * transient dialogs from the DOM.
   */
  reset() {
    // A commit still saving belongs to the session being left: it must not
    // write into the next one, and the next one's commits must not join it.
    this.#session += 1;
    this.#exporting = null;
    document.getElementById('componentEditorExport')?.removeAttribute('disabled');

    if (this.newComp) {
      this.newComp.destroy();
      this.newComp = null;
    }
    this.testComps.forEach((comp) => comp.destroy());
    this.testComps.length = 0;

    if (this.currentAlias) {
      if (!this.committed) {
        const cached = Assets.cache.get(this.currentAlias);
        Assets.cache.remove(this.currentAlias);
        try { cached?.destroy(true); } catch (_e) { /* already destroyed */ }
      }
      this.currentAlias = null;
    }

    this.texture = null;
    this.committed = false;
    this.editingExisting = false;
    this.dirty = false;
    this.baseData = EditorController.#defaultBaseData();

    // Reset form inputs so a subsequent editor session starts fresh instead
    // of inheriting the previous component's category/baseplate/name/etc.
    // (onComponentSave reads these directly from the DOM.)
    const scaleInput = document.getElementById('componentScale');
    if (scaleInput) scaleInput.value = this.baseData.scale;
    const aliasInput = document.getElementById('componentAlias');
    if (aliasInput) aliasInput.value = this.baseData.alias;
    const nameInput = document.getElementById('componentName');
    if (nameInput) nameInput.value = this.baseData.name;
    clearComponentNameError();
    const categories = document.getElementById('componentCategories');
    if (categories) {
      const defaultIdx = Array.from(categories.options).findIndex((o) => o.value === this.baseData.category);
      categories.selectedIndex = defaultIdx >= 0 ? defaultIdx : 0;
    }
    const bpToggle = document.getElementById('componentBaseplateToggle');
    if (bpToggle) bpToggle.checked = false;
    const bpColor = document.getElementById('componentBaseplateColor');
    if (bpColor && bpColor.options && bpColor.options.length > 0) bpColor.selectedIndex = 0;
    document.getElementById('componentBaseplateField')
      ?.classList.toggle('hidden', this.baseData.category !== 'structures');
    document.getElementById('componentBaseplateColorField')?.classList.add('hidden');
    const connectionsList = document.getElementById('componentEditorConnectionsList');
    if (connectionsList) connectionsList.innerHTML = '';

    EditorController.#removeDialog(document.getElementById('editorSizeDialog'));
    this.#crop?.cancel();
    this.#crop = null;
    EditorController.#removeDialog(document.getElementById('editorCropDialog'));
    EditorController.#removeDialog(document.getElementById('editorExitDialog'));
    const connectionEditor = document.getElementById('connectionEditor');
    if (connectionEditor) {
      connectionEditor.classList.add('hidden');
      connectionEditor.setAttribute('data-connection', '-1');
    }
  }

  /**
   * Builds the category choices for the editor's category dropdown. "My MOCs" and
   * "Custom" are left out because editor-made components cannot be placed in them,
   * and "Structures" is moved to the top because it is the most common choice.
   * The other categories keep their original order.
   * @param {Map<String, String>} categories Category key to display name
   * @returns {Array<[String, String]>} Ordered [key, name] pairs
   */
  static editorCategories(categories) {
    const hidden = new Set(['mine', 'custom']);
    const entries = [...categories].filter(([key]) => !hidden.has(key));
    const first = entries.filter(([key]) => key === 'structures');
    return [...first, ...entries.filter(([key]) => key !== 'structures')];
  }

  /**
   * Attempts to compute default width/height/units values that would render
   * the given pixel dimensions as whole numbers in one of the supported units.
   * Iterates units in declaration order and returns the first whole-number match.
   * @param {number} pixelWidth
   * @param {number} pixelHeight
   * @returns {?{width: number, height: number, units: string}}
   */
  static computePrefill(pixelWidth, pixelHeight) {
    if (!Number.isFinite(pixelWidth) || !Number.isFinite(pixelHeight)) return null;
    if (pixelWidth <= 0 || pixelHeight <= 0) return null;
    const eps = 1e-6;
    for (const [units, multiplier] of Object.entries(EditorController.UNIT_MULTIPLIERS)) {
      const wq = pixelWidth / multiplier;
      const hq = pixelHeight / multiplier;
      if (Math.abs(wq - Math.round(wq)) < eps && Math.abs(hq - Math.round(hq)) < eps) {
        return { width: Math.round(wq), height: Math.round(hq), units };
      }
    }
    return null;
  }

  #showSizeDialog() {
    EditorController.#removeDialog(document.getElementById('editorSizeDialog'));
    const dialog = document.createElement('dialog');
    dialog.className = 'no-padding border surface-container-high small-round';
    dialog.id = 'editorSizeDialog';
    const prefill = this.texture
      ? EditorController.computePrefill(this.texture.width, this.texture.height)
      : null;
    const widthValue = prefill ? `value="${prefill.width}"` : '';
    const heightValue = prefill ? `value="${prefill.height}"` : '';
    const selectedUnits = prefill ? prefill.units : 'studs';
    const unitOptions = [
      ['studs', 'Studs'],
      ['inches', 'Inches'],
      ['feet', 'Feet'],
      ['centimeters', 'Centimeters'],
      ['millimeters', 'Millimeters']
    ].map(([value, label]) =>
      `<option value="${value}"${value === selectedUnits ? ' selected' : ''}>${label}</option>`
    ).join('');
    dialog.innerHTML = `
      <div>
        <header class="fill top-round small-round small-padding right-padding" style="min-block-size: 3.2rem;">
          <nav>
            <h6 class="max">Component Size</h6>
            <button class="circle medium transparent" data-ui="#editorSizeDialog">
              <i class="medium bold">close</i>
            </button>
          </nav>
        </header>
        <div style="padding-left: 0.5rem; padding-right: 0.5rem;">
          <div class="grid vertical-margin">
            <div class="s8">
              <div class="field label prefix middle-align large-space border medium no-margin">
                <i class="large no-round">width</i>
                <input id="editorSizeWidth" type="number" min="1" placeholder=" " ${widthValue} autofocus>
                <label>Width</label>
                <output class="invalid" id="editorSizeWidthError"></output>
              </div>
            </div>
            <div class="s4">
              <div class="field label suffix middle-align large-space border medium no-margin">
                <select id="editorSizeUnits">
                  ${unitOptions}
                </select>
                <label>Units</label>
                <i class="extra">arrow_drop_down</i>
              </div>
            </div>
          </div>
          <div class="grid vertical-margin">
            <div class="s8">
              <div class="field label prefix middle-align large-space border medium no-margin">
                <i class="large no-round">height</i>
                <input id="editorSizeHeight" type="number" min="1" placeholder=" " ${heightValue}>
                <label>Height</label>
                <output class="invalid" id="editorSizeHeightError"></output>
              </div>
            </div>
          </div>
        </div>
        <hr>
        <nav class="no-padding no-space no-margin">
          <button class="no-round max extra-text left-button primary-text" id="editorSizeDialogConfirm"><span>Confirm</span></button>
          <button class="no-round max extra-text right-button error" data-ui="#editorSizeDialog"><span>Cancel</span></button>
        </nav>
      </div>
    `;
    document.body.appendChild(dialog);
    let success = false;
    dialog.addEventListener('close', () => {
      if (!success) {
        this.layoutController.exitEditorMode();
      }
      EditorController.#removeDialog(dialog);
    });

    const closeDialog = () => ui('#editorSizeDialog');

    const widthInput = dialog.querySelector('#editorSizeWidth');
    const heightInput = dialog.querySelector('#editorSizeHeight');
    const unitsSelect = dialog.querySelector('#editorSizeUnits');
    const widthError = dialog.querySelector('#editorSizeWidthError');
    const heightError = dialog.querySelector('#editorSizeHeightError');
    const confirmButton = dialog.querySelector('#editorSizeDialogConfirm');

    const onConfirm = async () => {
      const width = widthInput.value;
      const height = heightInput.value;

      widthError.innerText = '';
      heightError.innerText = '';
      widthInput.parentElement.classList.remove('invalid');
      heightInput.parentElement.classList.remove('invalid');

      if (width.length === 0 || isNaN(width) || parseFloat(width) <= 0) {
        widthError.innerText = 'Width must be a positive number';
        widthInput.parentElement.classList.add('invalid');
        widthInput.focus();
        return;
      }
      if (height.length === 0 || isNaN(height) || parseFloat(height) <= 0) {
        heightError.innerText = 'Height must be a positive number';
        heightInput.parentElement.classList.add('invalid');
        heightInput.focus();
        return;
      }

      const units = unitsSelect.value;
      const multiplier = EditorController.UNIT_MULTIPLIERS[units] || 16;
      const pixelWidth = parseFloat(width) * multiplier;
      const pixelHeight = parseFloat(height) * multiplier;

      if (success) {
        // A double tap, or Enter then a click, must not start a second crop.
        return;
      }
      success = true;
      confirmButton.disabled = true;
      closeDialog();

      if (this.texture && !aspectMatches(this.texture.width, this.texture.height, pixelWidth, pixelHeight)) {
        let ImageCropController;
        try {
          ({ ImageCropController } = await import('./imageCropController.js'));
        } catch (error) {
          // The size dialog has already closed as a success, so nothing else
          // would leave the editor, and its panel is not showing yet.
          console.error('Failed to load the crop dialog:', error);
          showSnackbar('Could not open the image cropper. Please try again.', 'error');
          this.layoutController.exitEditorMode();
          return;
        }
        const crop = new ImageCropController();
        this.#crop = crop;
        const cropped = await crop.show(this.texture, pixelWidth, pixelHeight);
        if (this.#crop !== crop) {
          // The editor was reset (left) while cropping. Exiting again would
          // clear and restore the layout a second time.
          return;
        }
        this.#crop = null;
        if (!cropped) {
          this.layoutController.exitEditorMode();
          return;
        }
        this.setTexture(cropped);
      }

      this.#showEditor(pixelWidth, pixelHeight);
    };

    [widthInput, heightInput, unitsSelect].forEach((el) => {
      el.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
          closeDialog();
        } else if (event.key === 'Enter' && !event.isComposing) {
          event.preventDefault();
          onConfirm();
        }
        event.stopPropagation();
      });
    });

    confirmButton.addEventListener('click', onConfirm);

    ui('#editorSizeDialog');
  }

  /**
   * 
   * @param {number} width 
   * @param {number} height 
   */
  #showEditor(width, height) {
    this.baseData.image = this.texture;
    this.baseData.width = width;
    this.baseData.height = height;
    this.baseData.connections = [];

    this._createEditorComponent();
    this.newComp.sprite.setSize(width, height);
    this.baseData.scale = this.newComp.sprite.scale.x;

    document.getElementById('componentScale').value = this.newComp.sprite.scale.x;
    document.getElementById('componentAlias').value = this.baseData.alias;
    document.getElementById('componentName').value = this.baseData.name;
    clearComponentNameError();
    this.#showPanel();
  }

  /**
   * Replaces the component being edited with a fresh one built from baseData,
   * and clears away any test copies of the old one.
   *
   * A seam as much as a helper: a Component needs a live renderer and layout
   * layer, so specs replace this rather than building one.
   */
  _createEditorComponent() {
    if (this.newComp) {
      this.newComp.destroy();
      this.newComp = null;
    }
    this.testComps.forEach((comp) => comp.destroy());
    this.testComps.length = 0;

    const { app, currentLayer } = this.layoutController;
    this.newComp = new Component(
      this.baseData,
      { x: app.screen.width, y: app.screen.height, angle: 0 },
      currentLayer
    );
    currentLayer.addChild(this.newComp);
  }

  /**
   * Reveals the editor panel with the tools this user and session allow.
   * An existing MOC keeps its alias and size, so even admins do not get those
   * fields for one.
   */
  #showPanel() {
    document.getElementById('componentEditor').classList.remove('hidden');
    document.getElementById('componentEditorConnectionsList').innerHTML = '';
    document.getElementById('componentEditorTest').setAttribute('disabled', 'disabled');
    if (this.isAdmin) {
      document.getElementById('componentEditorConnections').classList.remove('hidden');
      document.getElementById('componentAliasField')
        .classList.toggle('hidden', this.editingExisting);
      document.getElementById('componentScaleField')
        .classList.toggle('hidden', this.editingExisting);
      document.getElementById('componentEditorTest').classList.remove('hidden');
      document.getElementById('componentEditorExit').classList.add('hidden');
      if (this.baseData.connections.length > 0) {
        this.updateConnections();
        document.getElementById('componentEditorTest').removeAttribute('disabled');
      }
    } else {
      document.getElementById('componentEditorConnections').classList.add('hidden');
      document.getElementById('componentAliasField').classList.add('hidden');
      document.getElementById('componentScaleField').classList.add('hidden');
      document.getElementById('componentEditorTest').classList.add('hidden');
      document.getElementById('componentEditorExit').classList.remove('hidden');
    }
  }

  updateConnections() {
    /** @type {HTMLUListElement} */
    const connectionsList = document.getElementById('componentEditorConnectionsList');
    connectionsList.innerHTML = '';
    this.baseData.connections.forEach((connection, index) => {
      const connectionItem = document.createElement('li');
      connectionItem.innerHTML = `<span class="instant"></span>${EditorController.getOrdinal(index + 1)} Connection<span class="delete" data-connection="${index}"></span><span class="edit" data-connection="${index}"></span>`;
      connectionsList.appendChild(connectionItem);
    });
    var items = document.querySelectorAll(".instant");
    for (var i=0; i < items.length; i++) {
      var item = items[i]
      item.addEventListener('mousedown', function(){
        this.style.cursor = "grabbing";
      });
      item.addEventListener('mouseover', function(){
        this.style.cursor = "grab";
      });
      item.addEventListener('mouseup', function(){
        this.style.cursor = "grab";
      });
    }
    let editItems = connectionsList.querySelectorAll(".edit");
    let callback = undefined;
    if (editItems.length > 0) {
      callback = this.onEditConnection.bind(this);
    }
    for (let i=0; i < editItems.length; i++) {
      let item = editItems[i];
      item.addEventListener('click', callback);
    }
    let deleteItems = connectionsList.querySelectorAll(".delete");
    let deleteCallback = undefined;
    if (deleteItems.length > 0) {
      deleteCallback = this.onDeleteConnection.bind(this);
    }
    for (let i=0; i < deleteItems.length; i++) {
      let item = deleteItems[i];
      item.addEventListener('click', deleteCallback);
    }
  }

  onComponentSave() {
    console.log('Save Component');
    this.dirty = true;
    this.baseData.scale = parseFloat(document.getElementById('componentScale').value);
    this.newComp.sprite.scale.set(Component.spriteScale(this.baseData));
    if (this.isAdmin) {
      let tempAlias = document.getElementById('componentAlias').value;

      const validAlias = tempAlias.replace(/[^a-zA-Z0-9_-]/g, '');

      if (validAlias !== tempAlias) {
        document.getElementById('componentAlias').value = validAlias;
        tempAlias = validAlias;
      }
      if (tempAlias !== this.baseData.alias) {
        this.committed = false;
      }
      this.baseData.alias = tempAlias;
    }
    const nameInput = document.getElementById('componentName');
    const nameError = document.getElementById('componentNameError');
    const trimmedName = nameInput.value.trim();
    if (trimmedName.length === 0) {
      // Corrected in place rather than rejected, like the alias above: this
      // runs on every field change, so there is no confirm step at which to
      // refuse. A blank name would reach createComponentBrowser, whose label,
      // title and search all assume there is one.
      nameInput.value = this.baseData.name;
      nameInput.parentElement.classList.add('invalid');
      if (nameError) {
        nameError.innerText = 'Name is required';
      }
    } else {
      this.baseData.name = trimmedName;
      nameInput.parentElement.classList.remove('invalid');
      if (nameError) {
        nameError.innerText = '';
      }
    }
    let categories = document.getElementById('componentCategories');
    if (this.baseData.category === 'structures' && categories.options[categories.selectedIndex].value !== 'structures') {
        document.getElementById('componentBaseplateToggle').checked = false;
        this.baseData.onbp = undefined;
        this.newComp.baseplateColor = undefined;
    }
    this.baseData.category = categories.options[categories.selectedIndex].value;
    if (this.baseData.category === 'structures') {
      if (document.getElementById('componentBaseplateToggle').checked) {
          this.baseData.onbp = parseInt(document.getElementById('componentBaseplateColor').value.slice(1), 16);
          this.newComp.baseplateColor = this.baseData.onbp;
      } else if (this.baseData.onbp !== undefined) {
          this.baseData.onbp = undefined;
          this.newComp.baseplateColor = undefined;
      }
    }
  }

  /**
   * 
   * @param {Event} event 
   */
  onDeleteConnection(event) {
    let index = parseInt(event.currentTarget.getAttribute('data-connection'));
    console.log(`Delete Connection ${index}`);
    // TODO: Implement this
  }

  /**
   * 
   * @param {Event} event 
   */
  onEditConnection(event) {
    let index = parseInt(event.currentTarget.getAttribute('data-connection'));
    console.log(`Edit Connection ${index}`);
    document.getElementById('connectionEditorTitle').innerHTML = `Edit Connection ${index + 1}`;
    let editor = document.getElementById('connectionEditor');
    let connectionNext = document.getElementById('connectionNext');
    connectionNext.innerHTML = '';
    this.baseData.connections.forEach((connection, i) => {
      let option = document.createElement('option');
      option.value = i;
      option.title = `Connection ${i+1}`;
      option.innerHTML = `Connection ${i+1}`;
      if (i == this.baseData.connections[index].next) {
        option.selected = true;
      }
      connectionNext.appendChild(option);
    });
    document.getElementById('connectionType').value = this.baseData.connections[index].type;
    connectionNext.value = this.baseData.connections[index].next;
    document.getElementById('connectionExitAngle').value = this.baseData.connections[index].vector.exitAngle / Math.PI;
    document.getElementById('connectionAngle').value = this.baseData.connections[index].vector.angle / Math.PI;
    document.getElementById('connectionAngle').readOnly = 1;
    document.getElementById('connectionAngleLock').checked = 1;
    document.getElementById('connectionMagnitude').value = this.baseData.connections[index].vector.magnitude;
    document.getElementById('connectionMagnitude').readOnly = 1;
    document.getElementById('connectionMagnitudeLock').checked = 1;
    editor.setAttribute('data-connection', index);
    editor.classList.remove('hidden');
  }

  /**
   * 
   * @param {Event} event 
   */
  onEditConnectionSave(event) {
    let index = parseInt(document.getElementById('connectionEditor').getAttribute('data-connection'));
    console.log(`Save Connection ${index}`);
    if (index < 0) {
      return;
    }
    this.dirty = true;
    // TODO: Validate the input
    this.baseData.connections[index].type = parseInt(document.getElementById('connectionType').value);
    this.baseData.connections[index].next = parseInt(document.getElementById('connectionNext').value);
    this.baseData.connections[index].vector.exitAngle = Pose.normalizeAngle(parseFloat(document.getElementById('connectionExitAngle').value) * Math.PI);
    if (!document.getElementById('connectionMagnitudeLock').checked) {
      this.baseData.connections[index].vector.magnitude = parseFloat(document.getElementById('connectionMagnitude').value);
    }
    if (!document.getElementById('connectionAngleLock').checked) {
      this.baseData.connections[index].vector.angle = Pose.normalizeAngle(parseFloat(document.getElementById('connectionAngle').value) * Math.PI);
    }
    if (this.newComp.connections[index]) {
      this.newComp.connections[index].type = this.baseData.connections[index].type;
      this.newComp.connections[index].nextConnectionIndex = this.baseData.connections[index].next;
      this.newComp.connections[index].offsetVector.exitAngle = this.baseData.connections[index].vector.exitAngle;
      if (!document.getElementById('connectionAngleLock').checked) {
        this.newComp.connections[index].offsetVector.angle = this.baseData.connections[index].vector.angle;
      }
      if (!document.getElementById('connectionMagnitudeLock').checked) {
        this.newComp.connections[index].offsetVector.magnitude = this.baseData.connections[index].vector.magnitude;
      }
      this.newComp.connections[index].updateCircle();
      if (this.newComp.connections[index].otherConnection) {
        let otherConnection = this.newComp.connections[index].otherConnection;
        let conPose = this.newComp.connections[index].getPose();
        conPose.turnAngle(Math.PI);
        let conIndex = 0;
        /** @type {Pose} */
        let newPos = otherConnection.component.baseData.connections[conIndex].vector.getStartPosition(conPose);
        otherConnection.component.x = Math.fround(newPos.x);
        otherConnection.component.y = Math.fround(newPos.y);
        otherConnection.component.sprite.rotation = newPos.angle;
        otherConnection.component.connections.forEach((connection) => {
          connection.updateCircle();
        });
      }
    }
  }

  onEditConnectionRefresh() {
    let index = parseInt(document.getElementById('connectionEditor').getAttribute('data-connection'));
    if (index < 0) {
      return;
    }
    if (this.newComp.connections[index]) {
      this.dirty = true;
      this.calculateConnectionVector(this.newComp.connections[index]);
      document.getElementById('connectionAngle').value = this.baseData.connections[index].vector.angle / Math.PI;
      document.getElementById('connectionMagnitude').value = this.baseData.connections[index].vector.magnitude;
      if (this.newComp.connections[index].otherConnection) {
        let otherConnection = this.newComp.connections[index].otherConnection;
        let conPose = this.newComp.connections[index].getPose();
        conPose.turnAngle(Math.PI);
        let conIndex = 0;
        /** @type {Pose} */
        let newPos = otherConnection.component.baseData.connections[conIndex].vector.getStartPosition(conPose);
        otherConnection.component.x = Math.fround(newPos.x);
        otherConnection.component.y = Math.fround(newPos.y);
        otherConnection.component.sprite.rotation = newPos.angle;
        otherConnection.component.connections.forEach((connection) => {
          connection.updateCircle();
        });
      }
    }
  }

  /**
   * Commits the component, guarding against re-entry. The cloud save inside
   * blocks on a network round-trip for several seconds, during which the editor
   * stays interactive; without this guard a second commit (the Commit button
   * again, or Save from the exit dialog) would run before `mocId` is set and
   * create a duplicate cloud MOC.
   *
   * A commit that arrives while one is in flight joins the existing one rather
   * than starting another, so metadata edited in between is not picked up until
   * the next commit.
   * @returns {Promise<void>}
   */
  async exportComponent() {
    if (this.#exporting) {
      return this.#exporting;
    }
    const exportButton = document.getElementById('componentEditorExport');
    exportButton?.setAttribute('disabled', 'disabled');
    const exporting = this.#exportComponent().finally(() => {
      // Not when the editor was reset meanwhile: the button and the slot then
      // belong to the next session.
      if (this.#exporting === exporting) {
        this.#exporting = null;
        exportButton?.removeAttribute('disabled');
      }
    });
    this.#exporting = exporting;
    return exporting;
  }

  /**
   * Generates the component JSON. Admins get a downloadable file; non-admins
   * get the same JSON logged to the console.
   *
   * Also hands the current baseData off to LayoutController by deep-copying
   * it into `trackData.bundles[0].assets` and generating a browser thumbnail.
   * After a successful hand-off the texture is marked committed so it is not
   * destroyed by subsequent reset() / setTexture() calls.
   */
  async #exportComponent() {
    const exportData = { ...this.baseData };
    if (exportData.onbp !== undefined) {
      exportData.onbp = new Color(this.baseData.onbp).toHex();
    }
    const data = JSON.stringify(exportData, ['alias', 'name', 'category', 'src', 'scale', 'connections', 'type', 'vector', 'next', 'make', 'onbp', 'mine']);
    if (this.isAdmin) {
      const blob = new Blob([data], { type: 'application/json' });
      saveAs(blob, `${this.baseData.alias}.json`);
    }

    const bundle = this.layoutController.trackData.bundles[0];
    const trackCopy = EditorController.#copyBaseData(this.baseData);
    // Everything from here on works from trackCopy, so a change made while the
    // commit below is still awaiting belongs to the next commit.
    this.dirty = false;
    // The editor can be left while this awaits. Its state is then the next
    // session's, so nothing below an await may write to it.
    const session = this.#session;
    const { editingExisting } = this;
    if (this.committed) {
      // Already committed: the image is set, but other properties may need updating
      /** @type {TrackData} */
      const existingAsset = bundle.assets.find(asset => asset.alias === trackCopy.alias);
      if (existingAsset) {
        Object.assign(existingAsset, trackCopy);
        existingAsset.image = await this.layoutController.extractTrackImage(existingAsset);
      }
    } else {
      bundle.assets.push(trackCopy);
      // Before the await: the texture belongs to the pushed asset from now on.
      this.committed = true;
      trackCopy.image = await this.layoutController.extractTrackImage(trackCopy);
    }
    this.layoutController.createComponentBrowser();

    // An existing MOC that only lives in this browser stays that way. Saving
    // would create it in the cloud and re-key its alias, and the layout preserved
    // while the editor is open still names it by the old one.
    if (editingExisting && !trackCopy.mocId) {
      return;
    }

    // Persist to cloud when signed in; saveMocToCloud self-guards for
    // unauthenticated users. The local commit has already succeeded, so a cloud
    // failure must never reject: callers chain exitEditorMode() off this promise.
    const newAlias = await this.layoutController.saveMocToCloud(trackCopy.alias)
      .catch((error) => {
        console.error('Failed to save MOC to the cloud:', error);
        return null;
      });
    // CloudMocSync has already re-keyed the asset and its cached texture; only
    // the editor's own copy of the alias is left to update.
    if (newAlias && this.#session === session) {
      this.baseData.alias = newAlias;
      this.currentAlias = newAlias;
      document.getElementById('componentAlias').value = this.baseData.alias;
    }
  }

  /**
   * Calculates a connection's offsetVector using its circle's current position
   * @param {Connection} connection 
   */
  calculateConnectionVector(connection) {
    // TODO: Take component rotation into account (use rotate() method to "unrotate" the vector)
    const pv = PolarVector.fromPoses({x: 0, y: 0, angle: 0}, { x: connection.circle.x, y: connection.circle.y, angle: 0 });
    connection.offsetVector.magnitude = pv.magnitude;
    connection.offsetVector.angle = Pose.normalizeAngle(pv.angle);
    connection.updateCircle();
  }

  /**
   * 
   * @param {FederatedPointerEvent} event 
   * @param {Connection} connection 
   */
  onDragStart(event, connection) {
    if (event.button != 0 || !event.nativeEvent.isPrimary) {
      return;
    }
    let editor = document.getElementById('connectionEditor');
    editor.classList.add('hidden');
    editor.setAttribute('data-connection', '-1');
    this.dragTarget = connection;
    connection.circle.isDragging = true;
    connection.circle.dragStartPos = { x: connection.circle.x, y: connection.circle.y };
    connection.circle.alpha = 0.5;
    console.log(connection.uuid);
    window.app.stage.on('pointermove', this.onDragMove, this);
  }

  /**
   * 
   * @param {FederatedPointerEvent} event 
   */
  onDragMove(event) {
    if (this.dragTarget) {
      let a = event.getLocalPosition(this.dragTarget.component);
      this.dragTarget.circle.x = a.x;
      this.dragTarget.circle.y = a.y;
    }
  }

  onDragEnd() {
    if (this.dragTarget) {
      this.dragTarget.circle.isDragging = false;
      this.dragTarget.circle.alpha = 1.0;
      this.calculateConnectionVector(this.dragTarget);
      this.dragTarget = null;
      this.dirty = true;
    }
    window.app.stage.off('pointermove', this.onDragMove);
    //window.app.stage.off('pointerupoutside', EditorController.onDragEnd);
  }

  /**
   * Converts a number into its ordinal representation.
   * @param {Number} n - The number to convert
   * @returns {String} The number with its ordinal suffix (e.g., 1st, 2nd, 3rd, 4th)
   * @example
   * getOrdinal(1)  // returns "1st"
   * getOrdinal(2)  // returns "2nd"
   * getOrdinal(3)  // returns "3rd"
   * getOrdinal(4)  // returns "4th"
   * getOrdinal(21) // returns "21st"
   */
  static getOrdinal(n) {
    const s = ["th", "st", "nd", "rd"];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  }
}