/*!
 * Copyright (c) 2026 BrickLayouts. All rights reserved.
 */

import { Assets, Application, Bounds, Color, Container, FederatedPointerEvent, FederatedWheelEvent, Graphics, path, Point, Rectangle, Sprite, Texture, TilingSprite } from '../pixi.mjs';
import { Component, ComponentOptions, DEFAULT_CIRCLE_PERCENTAGE, ColorNameToHex, HexToColorName } from '../model/component.js';
import { ComponentGroup } from '../model/componentGroup.js';
import { Configuration, SerializedConfiguration } from '../model/configuration.js';
import { Connection } from '../model/connection.js';
import { LayoutLayer, SerializedLayoutLayer } from '../model/layoutLayer.js';
import { PolarVector } from '../model/polarVector.js';
import { Pose } from '../model/pose.js';
import { getOptionIndexByValue, isValidLayoutName, isMac } from '../utils/utils.js';
import { validateSerializedMoc } from '../utils/mocValidation.js';
import { stripMocComponents } from '../utils/layoutMocs.js';
import { showSnackbar } from '../utils/snackbar.js';
import { PublicLayoutLoader } from '../public-cloud/publicLayoutLoader.js';
import { UndoManager } from './undoManager.js';
import '../FileSaver.min.js';

/**
 * @typedef {import('../cloud/cloudMocSync.js').CloudMocSync} CloudMocSync
 * @typedef {import('../cloud/cloudMocSync.js').MocUploadResult} MocUploadResult
 * @typedef {import('../cloud/cloudLayoutSave.js').CloudLayoutSave} CloudLayoutSave
 * @typedef {import('../cloud/cloudStorageController.js').CloudStorageError} CloudStorageError
 * @typedef {import('../cloud/cloudStorageController.js').CloudStorageManager} CloudStorageManager
 * @typedef {import('./authenticationController.js').AuthenticationManager} AuthenticationManager
 * @typedef {import('./editorController.js').EditorController} EditorController
 */

/**
 * @typedef {Object} ConnectionData
 * @property {Number} type
 * @property {PolarVector} vector
 * @property {Number} next
 * @property {Number} [c] Curve to one side? 0 for left, 1 for right, undefined for straight
 */
let ConnectionData;
export { ConnectionData };

/**
 * Types of Track Data.
 * @readonly
 * @enum {String}
 */
const DataTypes = Object.freeze({
  /** Represents a track component. */
  TRACK: "track",
  /** Represents a shape component. */
  SHAPE: "shape",
  /** Represents a baseplate component. */
  BASEPLATE: "baseplate",
  /** Represents a text component. */
  TEXT: "text",
  /** Represents a tileable component. */
  TILEABLE: "tileable",
  /** Represents a photo component (camera-icon sprite + droplet/pin graphics outline). */
  PHOTO: "photo"
});
export { DataTypes };

/**
 * @typedef {Object} TrackData
 * @property {String} alias
 * @property {String} name
 * @property {String} category
 * @property {String} src
 * @property {HTMLImageElement} image
 * @property {Number} [scale]
 * @property {Array<ConnectionData>} [connections]
 * @property {DataTypes} [type] The type of the track.
 * @property {Number} [color] The color of the component, represented as a hexadecimal number. Only used for shapes and baseplates.
 * @property {Number} [width] The width of the component, in pixels. Only used for shapes and baseplates.
 * @property {Number} [height] The height of the component, in pixels. Only used for shapes and baseplates.
 * @property {Number} [onbp] The default baseplate color to render this structure on. The presence of this property indicates the structure is designed to be placed on a baseplate (i.e., has bottom studs).
 * @property {Number} [mine] Whether this track is user-created and should be shown in the "My MOCs" category (1 for true, 0 or undefined for false).
 * @property {Number} [textureRatio] For a MOC whose image was shrunk to fit the GPU, the
 *   texture's size over the image's. Never saved.
 * @property {String|Blob} [sourceImage] For such a MOC, the full-size image: the embedded
 *   data URL, or the image fetched from `src`. Never saved.
 */
let TrackData;
export { TrackData };

/**
 * @typedef {Object} LayoutMetadata
 * @property {String} [name] The user-defined name of the layout.
 * @property {String} [cloudId] The unique identifier for the layout in cloud storage.
 * @property {String} [s3Key] The S3 object key where the layout data is stored.
 * @property {String} [lastSaved] ISO 8601 timestamp of when the layout was last saved to cloud.
 * @property {String} [source] The source of the layout ('local' or 'cloud').
 * @property {Number} [version] The version number of the layout in cloud storage.
 * @property {Boolean} [isPublic] Whether the layout is publicly shared.
 * @property {String} [shareCode] The public share code for the layout, if it is shared.
 */
let LayoutMetadata;
export { LayoutMetadata };

/**
 * A custom (user-created) MOC embedded in a downloaded layout file, so the
 * layout can be reopened without the MOC being present in the manifest.
 * @typedef {Object} SerializedMoc
 * @property {String} alias
 * @property {String} name
 * @property {String} category
 * @property {String} [textureData] The component's texture as an image data URL.
 *   Required in layout files, which are untrusted; see _validateImportData.
 * @property {String} [src] A URL to fetch the texture from. Only ever supplied by
 *   the server (cloud and public layouts); never accepted from a layout file.
 * @property {Number} [scale]
 * @property {Number} [make]
 * @property {DataTypes} [type]
 * @property {Array<Object>} [connections]
 * @property {Number} [color]
 * @property {Number} [width]
 * @property {Number} [height]
 * @property {String} [onbp] The default baseplate color as a hex string (e.g. "#237841").
 * @property {Number} [isTree]
 */
let SerializedMoc;
export { SerializedMoc };

/**
 * @typedef {Object} SerializedLayout
 * @property {Number} version The version number of the format of this layout.
 * @property {Number} date The timestamp of when this layout was saved, in milliseconds since epoch.
 * @property {Number} [x] The x-coordinate of the layout's position in the workspace.
 * @property {Number} [y] The y-coordinate of the layout's position in the workspace.
 * @property {Number} [zoom] The zoom level of the layout.
 * @property {Array<SerializedLayoutLayer>} layers The layers of the layout.
 * @property {SerializedConfiguration} config The configuration settings for the layout.
 * @property {LayoutMetadata} [metadata] Optional metadata for cloud storage and naming.
 * @property {Array<SerializedMoc>} [mocs] Custom MOCs used by this layout, embedded so they survive a round trip.
 */
let SerializedLayout;
export { SerializedLayout };

/**
 * The current version of the serialized file format.
 * @type {Number}
 * @constant
 * @readonly
 * @default 2
 */
const CurrentFormatVersion = 2;
export { CurrentFormatVersion };

/**
 * Drag thresholds for component movement.
 * @type {Number}
 * @constant
 * @default 8.0
 */
const DRAG_THRESHOLD = 8.0;

/**
 * Drag threshold for movement of components with connections.
 * @type {Number}
 * @constant
 * @default 16.0
 */
const DRAG_THRESHOLD_CONNECTION = 16.0;

/**
 * Index of the "All" category in the category dropdown.
 * @type {Number}
 * @constant
 * @default 0
 */
const ALL_CATEGORY_INDEX = 0;
/** Screens on which styles.css shows the MOC menu as a bottom sheet. */
const MOC_MENU_SHEET_QUERY = '(max-width: 50rem)';

/**
 * How long a touch must be held on a button, in ms, before its menu opens.
 * @type {Number}
 * @constant
 * @default 500
 */
const LONG_PRESS_MS = 500;

/**
 * How far a touch may wander, in px, before it stops counting as a press-and-hold.
 * @type {Number}
 * @constant
 * @default 10
 */
const LONG_PRESS_MOVE_TOLERANCE = 10;

/**
 * TrackData properties persisted for a custom MOC embedded in a layout file.
 * `image` and `src` are deliberately excluded; the texture travels as an
 * embedded data URL in `textureData` instead.
 * @type {Array<String>}
 * @constant
 */
const MOC_TRACK_KEYS = ['alias', 'name', 'category', 'scale', 'make', 'type', 'connections', 'color', 'width', 'height', 'onbp', 'isTree'];

/**
 * Image data URLs accepted for an embedded custom MOC texture. Exported because
 * cloudMocSync.js asserts the same shape before uploading, and a second copy of
 * this pattern would be a place for the two to drift apart.
 * @type {RegExp}
 * @constant
 */
const MOC_TEXTURE_DATA_URL = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
export { MOC_TEXTURE_DATA_URL };

export class LayoutController {
  static _instance = null;

  /**
   * How long a cloud layout load waits for the user's cloud MOCs to finish
   * loading before giving up, in milliseconds.
   * @type {Number}
   */
  static CLOUD_MOCS_WAIT_MS = 3 * 60 * 1000;

  /**
   * How often a layout waiting on the cloud MOCs checks whether its own have
   * registered.
   * @type {Number}
   */
  static CLOUD_MOCS_POLL_MS = 250;

  /** The `code` of the error thrown when that wait runs out. */
  static CLOUD_MOCS_TIMEOUT = 'CLOUD_MOCS_TIMEOUT';

  /**
   * @type {?Component | ComponentGroup}
   */
  static dragTarget = null;

  /**
   * @type {Number}
   */
  static dragDistance = 0;

  /**
   * @type {Boolean}
   * Flag to track if Alt key was pressed when drag started (for duplication)
   */
  static dragWithAlt = false;

  /**
   * @type {?String}
   * When set to 'add' or 'duplicate', onDragEnd records this type instead of 'move'.
   */
  static dragIsNewComponent = null;

  /**
   * @type {?Object}
   */
  static preDragPose = null;

  /**
   * @type {?Array<{componentUuid: String, previousPose: {x: Number, y: Number, angle: Number}}>}
   */
  static preDragComponentPoses = null;

  /**
   * @type {?Component | ComponentGroup}
   */
  static selectedComponent = null;
 
  /**
   * @type {Boolean}
   */
  static isSelecting = false;

  /**
   * @type {Boolean}
   */
  static isPanning = false;

  /**
   * @type {Number}
   */
  static panDistance = 0;

  /**
   * @type {Map<Number, PointerEvent>}
   */
  static eventCache = new Map();

  /**
   * @type {Number}
   */
  static previousPinchDistance = -1;

  /** @type {?EditorController} */
  static editorController = null;

  /**
   * @type {?HTMLElement}
   * The component browser button currently being dragged
   */
  static browserDragButton = null;

  /**
   * @type {?TrackData}
   * The track data for the component browser button being dragged
   */
  static browserDragTrack = null;

  /**
   * @type {Number}
   * Distance dragged from the browser button
   */
  static browserDragDistance = 0;

  /**
   * @type {?{x: Number, y: Number}}
   * Starting position of browser button drag
   */
  static browserDragStartPos = null;

  static browserMobileClick = false;

  /**
   * @type {?HTMLElement}
   * Ghost preview element following cursor during browser drag
   */
  static ghostElement = null;

  /**
   * @type {?Function}
   * Bound reference to _onBrowserDragMove for event listener removal
   */
  static boundBrowserDragMove = null;

  /**
   * @type {?Function}
   * Bound reference to _onBrowserDragEnd for event listener removal
   */
  static boundBrowserDragEnd = null;

  static PRIORITY_ASSET_COUNT = 10;

  /**
   * The currently active layer
   * @type {LayoutLayer}
   */
  #currentLayer = null;

  /**
   * The type of custom component being created.
   * @type {DataTypes}
   */
  #customComponentType = "shape";

  /**
   * The selected baseplate color hex value for the structure color dialog.
   * @type {string}
   */
  #selectedStructureColor = "";

  /**
   * The selected tile type for the tileable component dialog.
   * @type {string}
   */
  #selectedTileType = "";

  /**
   * Metadata for the current layout (name, cloud references, etc.)
   * @type {LayoutMetadata}
   */
  #layoutMetadata = {};

  /**
   * Cloud MOC support, once the user is known to be signed in. Null while signed
   * out, which is what makes every cloud MOC delegate below a no-op rather than
   * a failed import.
   *
   * Deliberately a public field rather than a `#` private one: the specs build
   * controllers with Object.create(LayoutController.prototype), which does not
   * install private fields, and reading one on such an object throws. Here the
   * resulting `undefined` means exactly what the specs want it to mean.
   * @type {?CloudMocSync}
   */
  _cloudMocs = null;

  /**
   * The in-flight enableCloudMocs() import, so that a click arriving between
   * sign-in and the module landing waits for it instead of starting a second one.
   * @type {?Promise<?CloudMocSync>}
   */
  _cloudMocsReady = null;

  /**
   * Settles, never rejecting, when the in-flight loadCloudMocs() has finished,
   * whether the listing worked or not. Null when no load is in flight, which
   * is also the state of a signed-out session.
   * @type {?Promise<void>}
   */
  _cloudMocsLoading = null;

  /**
   * Cloud layout save and share policy, once the user is signed in and has cloud
   * access. Null otherwise, which hides the cloud menu items.
   * @type {?CloudLayoutSave}
   */
  _cloudLayout = null;

  /**
   * The in-flight enableCloudLayout() import, serving the same purpose for the
   * layout module that _cloudMocsReady does for the MOC one.
   * @type {?Promise<?CloudLayoutSave>}
   */
  _cloudLayoutReady = null;

  /**
   * 
   * @param {Application} [app] 
   * @returns {LayoutController}
   */
  static getInstance(app = null) {
    if (LayoutController._instance === null) {
      if (app === null) {
        throw new Error('LayoutController requires an Application instance to be passed to getInstance()');
      }
      LayoutController._instance = new LayoutController(app);
    }
    return LayoutController._instance;
  }

  /**
   * @param {Application} app
   */
  constructor(app) {
    if (LayoutController._instance !== null) {
      throw new Error('LayoutController is a singleton. Use getInstance() instead.');
    }

    /**
     * @type {Application}
     */
    this.app = app;
    /**
     * @type {Boolean}
     */
    this.readOnly = false;
    /**
     * True while the component Editor is active. When set, destructive
     * layout operations (delete of the editor's component, cloud save,
     * download, image export) are blocked. Toggled by `_enterEditorMode`
     * on entry and `exitEditorMode` on exit.
     * @type {Boolean}
     */
    this.editorMode = false;
    /**
     * @type {UndoManager}
     */
    this.undoManager = new UndoManager(this);
    /**
     * @type {HTMLDivElement}
     */
    this.componentBrowser = document.getElementById('componentBrowser');
    this.componentBrowser?.addEventListener('scroll', () => this._hideMocMenu());
    /**
     * @type {?Component | ComponentGroup}
     */
    this.copiedComponent = null;
    /**
     * @type {HTMLSelectElement}
     */
    this.groupSelect = document.getElementById('categories');
    /**
     * @type {HTMLInputElement}
     */
    this.searchElement = document.getElementById('searchText');
    /**
     * @type {Object}
     */
    this.trackData = Assets.get(path.toAbsolute('../data/manifest.json'));
    /**
     * @type {Map<String, String>}
     */
    this.categories = new Map(Object.entries(this.trackData.categories));
    this.categories.set('mine', 'My MOCs');
    /**
     * @type {Boolean}
     */
    this.isSpaceDown = false;
    /**
     * @type {Point}
     */
    this.panOffset = new Point();
    /**
     * The grid
     * @type {Graphics}
     */
    this.grid = new Graphics();
    /**
     * The subgrid
     * @type {Graphics}
     */
    this.subGrid = new Graphics();

    app.stage.addChild(this.subGrid);
    app.stage.addChild(this.grid);

    /**
     * App configuration
     * @type {Configuration}
     */
    this.config = Configuration.getInstance();

    /**
     * @type {Container}
     */
    this.workspace = new Container();
    this.workspace.scale.set(this.config.defaultZoom);
    app.stage.addChild(this.workspace);

    /**
     * Selection box for multiple selection
     * @type {Graphics}
     */
    this.selectBox = new Graphics();
    this.selectBox.eventMode = 'none';
    this.selectBox.visible = false;
    app.stage.addChild(this.selectBox);

    /**
     * @type {Array<LayoutLayer>}
     */
    this.layers = [];

    this.#currentLayer = null;

    this.initLayerUI();

    this.newLayer();

    this.initCustomComponentUI();

    this.initStructureColorUI();

    this.initRandomTreesUI();

    this.checkBackgroundColorChange();

    this.drawGrid();

    var option = document.createElement('option');
    option.value = "all";
    option.title = "All";
    option.innerHTML = '<span class="label">All</span>';
    option.selected = true;
    this.groupSelect.appendChild(option);
    this.categories.forEach((value, key, map) => {
      var option = document.createElement('option');
      option.value = key;
      option.title = value;
      option.innerHTML = '<span class="label">' + value + '</span>';
      this.groupSelect.appendChild(option);
    });
    this.groupSelect.addEventListener('change', () => {
      this.createComponentBrowser();
    });

    this.searchElement.addEventListener('keydown', (event) => {
      event.stopPropagation();
    });
    this.searchElement.addEventListener('keyup', (event) => {
      event.stopPropagation();
    });
    this.searchElement.addEventListener('input', () => {
      this.createComponentBrowser();
      if (this.searchElement.value.trim().length === 0) {
        this.searchElement.classList.remove('hasInput');
      } else {
        this.searchElement.classList.add('hasInput');
      }
    });

    document.getElementById('searchClearButton').addEventListener('click', () => {
      this.searchElement.value = '';
      this.searchElement.classList.remove('hasInput');
      this.createComponentBrowser();
    });
    document.getElementById('buttonRotate').addEventListener('click', () => this.rotateSelectedComponent());
    document.getElementById('buttonRemove').addEventListener('click', this.deleteSelectedComponent.bind(this));
    document.getElementById('buttonDownload').addEventListener('click', this.downloadLayout.bind(this));
    document.getElementById('buttonImport').addEventListener('click', this.onImportClick.bind(this));
    document.getElementById('buttonCloudSave')?.addEventListener('click', this.onCloudSaveClick.bind(this));
    document.getElementById('buttonMenu').addEventListener('click', () => { LayoutController.selectComponent(null); });
    document.getElementById('buttonExport').addEventListener('click', this.exportLayout.bind(this));
    document.getElementById('buttonNewLayout')?.addEventListener('click', this.onNewLayoutClick.bind(this));
    document.getElementById('mobileButtonNewLayout')?.addEventListener('click', this.onNewLayoutClick.bind(this));
    document.getElementById('confirmNewLayout')?.addEventListener('click', this.onConfirmNewLayout.bind(this));
    document.getElementById('mobileButtonDownload')?.addEventListener('click', this.downloadLayout.bind(this));
    document.getElementById('mobileButtonImport')?.addEventListener('click', this.onImportClick.bind(this));
    document.getElementById('mobileButtonCloudSave')?.addEventListener('click', this.onCloudSaveClick.bind(this));
    document.getElementById('mobileButtonExport')?.addEventListener('click', this.exportLayout.bind(this));
    document.getElementById('confirmLayoutName')?.addEventListener('click', this.onConfirmLayoutName.bind(this));
    const layoutNameInput = document.getElementById('layoutNameInput');
    layoutNameInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        this.onConfirmLayoutName();
      }
      if (event.key === 'Escape') {
        ui("#layoutNameDialog");
      }
      event.stopPropagation();
    });
    layoutNameInput.addEventListener('input', (event) => {
      if (event.target.value.length > 0) {
        event.target.parentElement.classList.remove('invalid');
      }
    });
    document.getElementById('buttonLayoutName').addEventListener('click', this.onLayoutNameClick.bind(this));
    window.addEventListener('keydown', this.onKeyDown.bind(this));
    window.addEventListener('keyup', this.onKeyUp.bind(this));

    /**
     * Floating toolbar element for selected component
     * @type {HTMLDivElement}
     */
    this.selectionToolbar = document.getElementById('selectionToolbar');

    /**
     * Context menu for selected component
     * @type {HTMLMenuElement}
     */
    this.selectionToolMenu = document.getElementById('selToolMenu');

    /**
     * Read-only photo details balloon shown when a photo component is selected.
     * @type {HTMLElement}
     */
    this.photoDetailsBalloon = document.getElementById('photoDetailsBalloon');
    /** @type {HTMLElement} */
    this.photoDetailsTitle = document.getElementById('photoDetailsTitle');
    /** @type {HTMLImageElement} */
    this.photoDetailsImg = document.getElementById('photoDetailsImg');

    // Wire photo create/save dialog buttons.
    document.getElementById('createPhotoDialog')?.addEventListener('click', () => this.onCreatePhoto());
    document.getElementById('savePhotoDialog')?.addEventListener('click', () => this.onSavePhoto());
    this.initPhotoDialog();
    // Wire toolbar actions to existing handlers
    this.selectionToolbar?.querySelector('#selToolRotate')?.addEventListener('click', () => this.rotateSelectedComponent());
    this.selectionToolbar?.querySelector('#selToolMenuRotate')?.addEventListener('click', () => this.rotateSelectedComponent());
    this.selectionToolbar?.querySelector('#selToolFlip')?.addEventListener('click', () => this.flipSelectedComponent());
    this.selectionToolbar?.querySelector('#selToolMenuFlip')?.addEventListener('click', () => this.flipSelectedComponent());
    this.selectionToolbar?.querySelector('#selToolDuplicate')?.addEventListener('click', () => this.duplicateSelectedComponent());
    this.selectionToolbar?.querySelector('#selToolMenuDuplicate')?.addEventListener('click', () => this.duplicateSelectedComponent());
    this.selectionToolbar?.querySelector('#selToolCopy')?.addEventListener('click', () => this.copySelectedComponent());
    this.selectionToolbar?.querySelector('#selToolPaste')?.addEventListener('click', () => this.pasteComponent());
    this.selectionToolbar?.querySelector('#selToolDelete')?.addEventListener('click', () => this.deleteSelectedComponent());
    this.selectionToolbar?.querySelector('#selToolMenuDelete')?.addEventListener('click', () => this.deleteSelectedComponent());
    this.selectionToolbar?.querySelector('#selToolEdit')?.addEventListener('click', () => this.editSelectedComponent());
    this.selectionToolbar?.querySelector('#selToolLock')?.addEventListener('click', () => this.lockComponent());
    this.selectionToolbar?.querySelector('#selToolUnlock')?.addEventListener('click', () => this.unlockComponent());
    this.selectionToolbar?.querySelector('#selToolMenuLock')?.addEventListener('click', () => this.lockComponent());
    this.selectionToolbar?.querySelector('#selToolMenuUnlock')?.addEventListener('click', () => this.unlockComponent());
    this.selectionToolbar?.querySelector('#selToolBringFront')?.addEventListener('click', () => this.bringSelectedComponentToFront());
    this.selectionToolbar?.querySelector('#selToolSendBack')?.addEventListener('click', () => this.sendSelectedComponentToBack());
    this.selectionToolbar?.querySelector('#selToolMenuGroup')?.addEventListener('click', () => this.makeGroupPermanent());
    this.selectionToolbar?.querySelector('#selToolMenuUngroup')?.addEventListener('click', () => this.ungroupComponents());
    this.selectionToolbar?.querySelector('#selToolMenuCreateMoc')
      ?.addEventListener('click', () => this.createMocFromSelection());
    this.selectionToolbar?.querySelector('#selToolMenuSelectAll')?.addEventListener('click', () => this.selectAll());
    this.selectionToolbar?.querySelector('#selToolMenuSelectConnected')?.addEventListener('click', () => this.selectConnected());

    if (isMac()) {
      document.querySelectorAll('.ctrl-key').forEach(el => el.textContent = '⌘');
      document.querySelectorAll('.del-key').forEach(el => el.textContent = '⌫');
    }
  }

  /**
   * Sanitizes a filename extracted from URL path to prevent security issues
   * @param {string} filename - The raw filename from URL
   * @returns {string} - Sanitized filename safe for file operations
   */
  _sanitizeFilename(filename) {
    if (!filename || typeof filename !== 'string') {
      return null;
    }

    // Remove leading/trailing slashes and whitespace
    filename = filename.trim().replace(/^\/+|\/+$/g, '');

    // Remove any file extensions (after path traversal prevention)
    filename = filename.replace(/\.[a-zA-Z0-9]+$/, '');

    // Prevent path traversal by removing any path separators and dots
    filename = filename.replace(/[\/\\\.]/g, '');

    // Keep only alphanumeric characters (letters, numbers, hyphens)
    filename = filename.replace(/[^a-zA-Z0-9\-]/g, '');

    // Ensure filename is not empty and has reasonable length
    if (!filename || filename.length === 0 || filename.length > 50) {
      return null;
    }
    
    return filename;
  }

  /**
   * Process metadata for a base data asset. Does not require the texture to be loaded.
   * @param {TrackData} asset
   */
  _processAssetMetadata(asset) {
    if (asset.type === void 0) {
      asset.type = DataTypes.TRACK;
    }
    if (asset.color !== void 0 && typeof asset.color === 'string') {
      asset.color = parseInt(asset.color.slice(1), 16);
    }
    if (asset.onbp !== void 0 && typeof asset.onbp === 'string') {
      asset.onbp = parseInt(asset.onbp.slice(1), 16);
    }
    if (asset.connections && asset.connections.length > 0) {
      asset.connections = asset.connections.map((connection) => {
        return {...connection, vector: PolarVector.fromFloats(...(connection.vector))};
      });
    }
  }

  /**
   * Extract an HTML image element from a loaded track texture for display in the component browser.
   * Requires the track's texture to already be loaded in the asset cache.
   * @param {TrackData} track
   * @returns {Promise<HTMLImageElement>}
   */
  async extractTrackImage(track) {
    let texture = Assets.get(track.alias);
    let image;
    if (track.onbp !== void 0) {
      var tempGraphics = new Graphics();
      tempGraphics.rect(0, 0, texture.width, texture.height);
      tempGraphics.fill(track.onbp ?? 0xA0A5A9);
      var tempSprite = new Sprite(texture);
      tempGraphics.addChild(tempSprite);
      image = await this.app.renderer.extract.image({target: tempGraphics});
      tempSprite.destroy();
      tempGraphics.destroy();
    } else if ((track.type === DataTypes.SHAPE || track.type === DataTypes.BASEPLATE) && track.width !== void 0 && track.height !== void 0) {
      var tempGraphics = new Graphics();
      tempGraphics.rect(0, 0, track.width, track.height);
      tempGraphics.fill(track.color ?? 0xA0A5A9);
      image = await this.app.renderer.extract.image(tempGraphics);
      tempGraphics.destroy();
    } else if (track.type === DataTypes.TILEABLE) {
      var tempSprite = new TilingSprite({texture, width: 96, height: 96});
      image = await this.app.renderer.extract.image(tempSprite);
      tempSprite.destroy();
    } else {
      image = await this.app.renderer.extract.image(texture);
    }
    image.className = "track";
    image.alt = track.name;
    return image;
  }

  /**
   * Create a placeholder image for a track asset that hasn't been loaded yet.
   * @param {TrackData} track
   * @returns {HTMLImageElement}
   */
  _createPlaceholderImage(track) {
    const image = new Image();
    image.className = 'track';
    image.alt = track.name;
    image.src = 'data:image/svg+xml,' + encodeURIComponent(
      '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64">' +
      '<rect width="64" height="64" fill="#e0e0e0" rx="4"/>' +
      '</svg>'
    );
    return image;
  }

  /**
   * Replace a placeholder image with the real extracted image by updating src in-place.
   * @param {TrackData} track
   * @param {HTMLImageElement} realImage
   */
  _replacePlaceholderImage(track, realImage) {
    track.image.src = realImage.src;
  }

  /**
   * Background-load remaining assets and progressively update placeholder images.
   * Called without await so it runs in the background.
   * @param {string[]} aliases
   */
  async _backgroundLoadRemaining(aliases) {
    for (const alias of aliases) {
      await Assets.load(alias);
      const track = this.trackData.bundles[0].assets.find(t => t.alias === alias);
      if (track) {
        const realImage = await this.extractTrackImage(track);
        this._replacePlaceholderImage(track, realImage);
      }
    }
  }

  /**
   * Extract unique asset aliases referenced in a layout's component data.
   * Excludes 'shape' and 'text' types which use shared textures.
   * @param {SerializedLayout} data
   * @returns {string[]}
   */
  _extractLayoutAliases(data) {
    const aliases = new Set();
    data.layers.forEach(layer => {
      layer.components.forEach(comp => {
        if (comp.type !== 'shape' && comp.type !== 'text') {
          aliases.add(comp.type);
        }
      });
    });
    return [...aliases];
  }

  /**
   * The aliases a layout's components name that nothing can resolve yet: not in
   * the base data, and not among the MOCs the layout itself carries. In practice
   * these are MOCs, either cloud ones not registered yet or local ones that no
   * longer exist.
   * @param {SerializedLayout} data
   * @returns {string[]}
   */
  _unresolvedAliases(data) {
    const known = new Set(this.trackData.bundles[0].assets.map((track) => track.alias));
    if (Array.isArray(data.mocs)) {
      data.mocs.forEach((moc) => {
        if (typeof moc?.alias === 'string') {
          known.add(moc.alias);
        }
      });
    }
    return this._extractLayoutAliases(data).filter((alias) => !known.has(alias));
  }

  /**
   * Returns true if any component in the layout is a photo, which means we
   * need to also load the photoOutlineSvg asset before constructing components.
   * @param {SerializedLayout} data
   * @returns {Boolean}
   */
  _layoutHasPhotos(data) {
    return data.layers.some((layer) => layer.components.some((c) => c.type === 'photo'));
  }

  /**
   * Fetch layout data for read-only mode from either a public share code or file path.
   * @returns {Promise<Object|null>} The layout data, or null if not found
   */
  async _fetchReadOnlyLayoutData() {
    const urlPath = window.location.pathname;
    const rawFilename = urlPath.substring(1);
    const shareCode = PublicLayoutLoader.extractShareCodeFromPath(urlPath);

    if (shareCode) {
      const publicLayoutLoader = new PublicLayoutLoader();
      const publicLayoutData = await publicLayoutLoader.loadPublicLayout(shareCode);
      return { layoutData: publicLayoutData.layoutData, layoutName: publicLayoutData.layoutName, source: 'public' };
    }

    const sanitizedFilename = this._sanitizeFilename(rawFilename);
    if (!sanitizedFilename) {
      return null;
    }

    const layoutPath = path.toAbsolute(`../data/layouts/${sanitizedFilename}.json`);
    let layout = await Assets.load(layoutPath);
    return { layoutData: layout, layoutName: null, source: 'file' };
  }

  /**
   * Fetch and display the layout a read-only page is for, loading the assets it
   * places and nothing else. Those are loaded before this resolves, and so
   * before the loading overlay comes off: a visitor scanning a QR code on a
   * weak connection sees the layout as soon as its own assets arrive.
   *
   * MOCs the layout carries are registered first. Their aliases are not in the
   * manifest, so until then Assets would take them for URLs and fail the load.
   * MOCs it carries but does not place are left out entirely.
   * @returns {Promise<Boolean>} False if there is no such layout or it could
   *   not be loaded
   * @private
   */
  async _loadReadOnlyLayout() {
    try {
      const result = await this._fetchReadOnlyLayoutData();
      if (!result) {
        return false;
      }
      const { layoutData } = result;

      const neededAliases = this._extractLayoutAliases(layoutData);
      if (Array.isArray(layoutData.mocs)) {
        const placed = new Set(neededAliases);
        layoutData.mocs = layoutData.mocs.filter((moc) => placed.has(moc?.alias));
        if (layoutData.mocs.length > 0) {
          await this._loadLayoutMocs(layoutData.mocs);
        }
      }

      // An embedded MOC is already in the cache, and its alias is not one Assets
      // can resolve, so only what is not there yet is loaded.
      const unloaded = neededAliases.filter((alias) => !Assets.cache.has(alias));
      if (unloaded.length > 0) {
        await Assets.load(unloaded);
      }

      await this._importLayout(layoutData);
      if (result.layoutName) {
        this.setLayoutName(result.layoutName);
      }
      return true;
    } catch (error) {
      console.error('Failed to load the read-only layout:', error);
      return false;
    }
  }

  async init() {
    if (window.location.pathname !== '/') {
      this.readOnly = true;
      document.getElementById('layerAdd').parentElement.classList.add('hidden');
      document.getElementById('mobileLayerAdd').classList.add('hidden');
      document.getElementById('buttonRemove').disabled = true;
      document.getElementById('buttonRotate').disabled = true;
      document.getElementById('buttonLayoutName').disabled = true;
      document.getElementById('layerList').classList.add('readonly');
      document.getElementById('mobileLayerList').classList.add('readonly');
    }

    // Process metadata for all assets (no textures needed)
    this.trackData.bundles[0].assets.forEach(asset => {
      this._processAssetMetadata(asset);
    });

    if (this.readOnly) {
      await Assets.load(['baseplate', 'shape', 'text']);
      this.createComponentBrowser();
      if (!(await this._loadReadOnlyLayout())) {
        document.getElementById('notfound').classList.remove('hidden');
      }
    } else {
      const allAssets = this.trackData.bundles[0].assets;
      const browserVisible = allAssets.filter(t =>
        t.alias !== 'baseplate' && t.alias !== 'shape' && t.alias !== 'text'
      );
      const priorityAliases = [
        'baseplate', 'shape', 'text',
        ...browserVisible.slice(0, LayoutController.PRIORITY_ASSET_COUNT).map(t => t.alias)
      ];
      await Assets.load(priorityAliases);

      // Kick off background loading of the photo outline SVG so it's likely
      // ready by the time the user creates their first photo component.
      Assets.add({ alias: 'photoOutlineSvg', src: 'photo-outline.svg', data: { parseAsGraphicsContext: true } });
      Assets.backgroundLoad('photoOutlineSvg');

      await Promise.all(allAssets.map(async (track) => {
        if (Assets.cache.has(track.alias)) {
          track.image = await this.extractTrackImage(track);
        } else {
          track.image = this._createPlaceholderImage(track);
        }
      }));

      this.createComponentBrowser();

      const remainingAliases = browserVisible
        .slice(LayoutController.PRIORITY_ASSET_COUNT)
        .map(t => t.alias)
        .filter(a => !Assets.cache.has(a));
      if (remainingAliases.length > 0) {
        this._backgroundLoadRemaining(remainingAliases);
      }
    }

    this.app.stage.eventMode = 'static';
    this.app.stage.hitArea = this.app.screen;
    this.app.stage.on('pointerup', LayoutController.onDragEnd);
    this.app.stage.on('touchstart', /** @param {FederatedPointerEvent} event */(event) => {
      if (!event.nativeEvent.isPrimary) {
        this.app.stage.off('pointermove', LayoutController.onPan);
      }
      LayoutController.eventCache.set(event.nativeEvent.pointerId, event.nativeEvent);
      if (LayoutController.eventCache.size === 1) {
        this.app.stage.on('touchend', LayoutController.onTouchEnd);
        this.app.stage.on('touchendoutside', LayoutController.onTouchEnd);
      } else if (LayoutController.eventCache.size === 2) {
        if (LayoutController.dragTarget) {
          LayoutController.dragTarget.alpha = 1;
          LayoutController.dragTarget.insertCollisionTree();
          LayoutController.dragTarget = null;
        }
        this._hideSelectionToolbar();
        this.app.stage.on('touchmove', LayoutController.onPinch, this);
        this.app.stage.off('pointermove', LayoutController.onPan);
        this.app.stage.off('pointerupoutside', LayoutController.onDragEnd);
        this.app.stage.off('pointermove', LayoutController.onDragMove);
      }
    });
    this.app.stage.on('pointerdown', /** @param {FederatedPointerEvent} event */(event) => {
      if (event.button === 0 && event.pointerType === "mouse" && LayoutController.dragTarget == null && !this.isSpaceDown) {
        LayoutController.isSelecting = false;
        LayoutController.isPanning = false;
        LayoutController.isDragging = false;
        LayoutController.panDistance = 0;
        this.panOffset.set(event.global.x, event.global.y);
        this.app.stage.on('pointermove', LayoutController.onSelectionMove, this);
        this.app.stage.on('pointerupoutside', LayoutController.onDragEnd);
        return;
      }
      if (event.button != 1 && !this.isSpaceDown && (event.pointerType != "touch" || !event.nativeEvent.isPrimary || LayoutController.dragTarget)) {
        LayoutController.isPanning = false;
        return;
      }
      if (event.button == 1 || (event.button == 0 && this.isSpaceDown)) {
        LayoutController.isPanning = true;
        this._hideSelectionToolbar();
        this.updateCursor();
      }
      LayoutController.panDistance = 0;
      this.panOffset.set(event.global.x - this.workspace.x, event.global.y - this.workspace.y);
      this.app.stage.on('pointermove', LayoutController.onPan, this);
      this.app.stage.on('pointerupoutside', LayoutController.onDragEnd);
    });
    this.app.stage.on('wheel', /** @param {FederatedWheelEvent} event */(event) => {
      const prePos = event.global;
      const preScale = this.workspace.scale.x;
      if (event.deltaY < 0) {
        this.workspace.scale.set(this.workspace.scale.x * 1.1);
      }
      if (event.deltaY > 0) {
        this.workspace.scale.set(this.workspace.scale.x / 1.1);
      }
      const scaleChange = this.workspace.scale.x / preScale;
      const postPos = new Point(
        (prePos.x - this.workspace.x) * scaleChange + this.workspace.x,
        (prePos.y - this.workspace.y) * scaleChange + this.workspace.y
      );
      this.workspace.position.set(this.workspace.x + prePos.x - postPos.x, this.workspace.y + prePos.y - postPos.y);
      this.drawGrid();
      this._positionSelectionToolbar();
    });
  }

  _createCustomComponentButton(type, labelText, iconSrc) {
    let button = document.createElement('button');
    button.title = labelText;
    let image = new Image();
    image.src = iconSrc;
    image.className = 'custom';
    button.appendChild(image);
    let label = document.createElement('span');
    label.textContent = labelText;
    button.appendChild(label);
    button.addEventListener('click', () => this.showCreateCustomComponentDialog(type));
    return button;
  }

  createComponentBrowser() {
    this._hideMocMenu();
    this.componentBrowser.innerHTML = '';
    if (this.readOnly) {
      document.getElementById('componentMenu').classList.add('hidden');
      return;
    }
    var selectedCategory = this.groupSelect.options[this.groupSelect.selectedIndex].value;
    var searchQuery = this.searchElement.value.trim().toLowerCase();
    if (selectedCategory === 'baseplates') {
      this.componentBrowser.appendChild(this._createCustomComponentButton(DataTypes.BASEPLATE, "Custom Baseplate", 'img/icon-add-black.png'));
    } else if (selectedCategory === 'custom') {
      this.componentBrowser.appendChild(this._createCustomComponentButton(DataTypes.SHAPE, "Custom Shape", 'img/icon-addshape-black.png'));
      this.componentBrowser.appendChild(this._createCustomComponentButton(DataTypes.TEXT, "Custom Text", 'img/icon-addtext-black.png'));
    } else if (selectedCategory === 'mine') {
      let mocButton = document.createElement('button');
      // Hidden by styles.css while body.editor-mode is set.
      mocButton.id = 'createMocButton';
      mocButton.title = 'Create MOC';
      let mocImage = new Image();
      mocImage.src = 'img/icon-add-black.png';
      mocImage.className = 'custom';
      mocButton.appendChild(mocImage);
      let mocLabel = document.createElement('span');
      mocLabel.textContent = 'Create MOC';
      mocButton.appendChild(mocLabel);
      mocButton.addEventListener('click', () => this._openImageForEditor());
      this.componentBrowser.appendChild(mocButton);
    }
    if ((selectedCategory === 'structures' && searchQuery.length === 0) || (searchQuery.length > 0 && 'random trees'.includes(searchQuery))) {
      let rtButton = document.createElement('button');
      rtButton.title = 'Random Trees';
      let rtImage = new Image();
      rtImage.src = 'img/icon-add-black.png';
      rtImage.className = 'custom';
      rtButton.appendChild(rtImage);
      let rtLabel = document.createElement('span');
      rtLabel.textContent = 'Random Trees';
      rtButton.appendChild(rtLabel);
      rtButton.addEventListener('click', () => this.showRandomTreesDialog());
      this.componentBrowser.appendChild(rtButton);
    }
    const allSelected = this.groupSelect.selectedIndex == ALL_CATEGORY_INDEX;
    // Under "All", MOCs go after the catalogue parts, whatever order they were
    // registered in, and before the Custom Baseplate/Shape/Text buttons.
    const mocButtons = [];
    this.trackData.bundles[0].assets.forEach(/** @param {TrackData} track */(track) => {
      const inCategory = allSelected || track.category === selectedCategory
        || (track.mine !== void 0 && selectedCategory === 'mine');
      const matchesSearch = searchQuery.length === 0
        || track.name.toLowerCase().includes(searchQuery);
      if (inCategory && matchesSearch && track.alias !== 'baseplate' && track.alias !== 'shape'
        && track.alias !== 'text') {
        let button = document.createElement('button');
        let label = document.createElement('span');
        label.textContent = track.name;
        button.title = track.name;
        button.appendChild(track.image);
        button.appendChild(label);
        button.dataset.trackAlias = track.alias;
        if (track.type === DataTypes.TILEABLE) {
          button.addEventListener('click', (e) => {
            if (this._consumeSuppressedBrowserClick()) {
              return;
            }
            this.#selectedTileType = track.alias;
            this.showCreateCustomComponentDialog(track.type, false, track.name)
          });
        } else if (track.type === DataTypes.PHOTO) {
          // Do nothing for now
          //button.addEventListener('click', () => this.showPhotoDialog(false));
          return;
        } else {
          button.addEventListener('pointerdown', this._onBrowserButtonPointerDown.bind(this, track));
          button.addEventListener('click', (e) => {
            if (this._consumeSuppressedBrowserClick()) {
              return;
            }
            if (e.pointerType !== 'mouse' || LayoutController.browserMobileClick) {
              LayoutController.browserMobileClick = false;
              this.addComponent(track, true);
            }
          });
        }
        if (track.mine !== void 0) {
          let more = document.createElement('i');
          more.classList.add('large', 'black-text', 'square');
          more.textContent = 'more_vert';
          more.style.cssText = 'pointer-events: all; position: absolute; top: 5px; right: 5px; '
            + 'text-shadow: -1px -1px 0 white,1px -1px 0 white,-1px  1px 0 white,1px  1px 0 white';
          more.addEventListener('pointerdown', (e) => {
            e.stopPropagation();
          });
          more.addEventListener('click', (e) => {
            e.stopPropagation();
            this._toggleMocMenu(more, track.alias);
          });
          button.appendChild(more);
          button.addEventListener('pointerdown', this._onMocLongPressStart.bind(this, track));
          // Android raises its own long-press menu (and offers to save the image).
          button.addEventListener('contextmenu', (e) => e.preventDefault());
          button.classList.add('mine');
        }
        if (allSelected && track.mine !== void 0) {
          mocButtons.push(button);
          return;
        }
        this.componentBrowser.appendChild(button);
      }
    });
    mocButtons.forEach((button) => this.componentBrowser.appendChild(button));
    if (allSelected && searchQuery.length === 0) {
      this.componentBrowser.appendChild(this._createCustomComponentButton(DataTypes.BASEPLATE, "Custom Baseplate", 'img/icon-add-black.png'));
      this.componentBrowser.appendChild(this._createCustomComponentButton(DataTypes.SHAPE, "Custom Shape", 'img/icon-addshape-black.png'));
      this.componentBrowser.appendChild(this._createCustomComponentButton(DataTypes.TEXT, "Custom Text", 'img/icon-addtext-black.png'));
    }
  }

  /**
   * The shared Edit/Delete menu for MOC browser buttons, built on first use.
   * @returns {HTMLMenuElement}
   * @private
   */
  _getMocMenu() {
    if (this._mocMenu) {
      return this._mocMenu;
    }
    document.getElementById('mocMenu')?.parentElement.remove();
    const nav = document.createElement('nav');
    nav.className = 'no-margin';
    const menu = document.createElement('menu');
    menu.id = 'mocMenu';
    menu.className = 'no-wrap extra-text';
    menu.innerHTML = `
      <li id="mocMenuEdit">
        <i class="large">edit</i>
        <div class="max"><div>Edit</div></div>
      </li>
      <li id="mocMenuDelete">
        <i class="large">delete</i>
        <div class="max"><div>Delete</div></div>
      </li>
    `;
    nav.appendChild(menu);
    document.body.appendChild(nav);
    menu.querySelector('#mocMenuEdit').addEventListener('click', () => {
      const alias = menu.dataset.alias;
      this._hideMocMenu();
      this.editMoc(alias);
    });
    menu.querySelector('#mocMenuDelete').addEventListener('click', () => {
      const alias = menu.dataset.alias;
      this._hideMocMenu();
      this.deleteMoc(alias);
    });
    this._mocMenu = menu;
    return menu;
  }

  /**
   * Open the MOC menu next to the given element. It opens below the element,
   * or above it when there is not enough room: the browser sits at the bottom
   * of the screen. On small screens styles.css shows it as a bottom sheet
   * instead, so it is not positioned here.
   * @param {HTMLElement} anchor The element the menu belongs to
   * @param {String} alias The alias of the MOC base data the menu acts on
   * @private
   */
  _showMocMenu(anchor, alias) {
    this._hideMocMenu();
    const menu = this._getMocMenu();
    menu.dataset.alias = alias;

    if (window.matchMedia?.(MOC_MENU_SHEET_QUERY).matches) {
      menu.style.left = '';
      menu.style.top = '';
    } else {
      this._positionMocMenu(menu, anchor);
    }
    menu.classList.add('active');

    this._mocMenuAnchor = anchor;
    this._mocMenuOutsideHandler = (event) => {
      // Not the anchor either: the 3-dot icon's own click toggles the menu shut.
      if (!menu.contains(event.target) && !anchor.contains(event.target)) {
        this._hideMocMenu();
      }
    };
    document.addEventListener('pointerdown', this._mocMenuOutsideHandler, true);
  }

  /**
   * Places the MOC menu below its anchor, or above it when there is not
   * enough room, keeping it on screen.
   * @param {HTMLMenuElement} menu
   * @param {HTMLElement} anchor
   * @private
   */
  _positionMocMenu(menu, anchor) {
    const margin = 8;
    let rect = anchor.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0 && anchor.parentElement) {
      // A hidden 3-dot icon has no box of its own; use the button it sits on.
      rect = anchor.parentElement.getBoundingClientRect();
    }
    const width = menu.offsetWidth;
    const height = menu.offsetHeight;
    let left = rect.left;
    left = Math.max(margin, Math.min(left, window.innerWidth - width - margin));
    let top = rect.bottom;
    if (top + height > window.innerHeight - margin) {
      top = Math.max(margin, rect.top - height);
    }
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  }

  /**
   * Close the MOC menu if it is open.
   * @private
   */
  _hideMocMenu() {
    if (this._mocMenuOutsideHandler) {
      document.removeEventListener('pointerdown', this._mocMenuOutsideHandler, true);
      this._mocMenuOutsideHandler = null;
    }
    this._mocMenuAnchor = null;
    if (this._mocMenu) {
      this._mocMenu.classList.remove('active');
      this._mocMenu.dataset.alias = '';
    }
  }

  /**
   * Open the MOC menu for the given anchor, or close it if it is already open there.
   * @param {HTMLElement} anchor
   * @param {String} alias
   * @private
   */
  _toggleMocMenu(anchor, alias) {
    if (this._mocMenuAnchor === anchor) {
      this._hideMocMenu();
    } else {
      this._showMocMenu(anchor, alias);
    }
  }

  /**
   * Handler for pointerdown on a MOC browser button. On touch screens, where
   * the 3-dot icon is never revealed by hovering, holding a finger on the
   * button opens the MOC menu instead. Any movement or a scroll (which the
   * browser reports as pointercancel) means the user is not holding still, and
   * the press is abandoned.
   * @param {TrackData} track
   * @param {PointerEvent} event
   * @private
   */
  _onMocLongPressStart(track, event) {
    this._suppressBrowserClick = false;
    if (event.pointerType === 'mouse') {
      return;
    }
    this._hideMocMenu();
    const button = /** @type {HTMLElement} */ (event.currentTarget);
    const startX = event.clientX;
    const startY = event.clientY;
    let timer = null;
    const cancel = () => {
      clearTimeout(timer);
      button.removeEventListener('pointermove', onMove);
      button.removeEventListener('pointerup', cancel);
      button.removeEventListener('pointercancel', cancel);
      button.removeEventListener('pointerleave', cancel);
    };
    const onMove = (moveEvent) => {
      if (Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY)
        > LONG_PRESS_MOVE_TOLERANCE) {
        cancel();
      }
    };
    timer = setTimeout(() => {
      cancel();
      LayoutController.browserMobileClick = false;
      // The click that follows lifting the finger must not add the component.
      this._suppressBrowserClick = true;
      this._showMocMenu(button, track.alias);
    }, LONG_PRESS_MS);
    button.addEventListener('pointermove', onMove);
    button.addEventListener('pointerup', cancel);
    button.addEventListener('pointercancel', cancel);
    button.addEventListener('pointerleave', cancel);
  }

  /**
   * Whether the browser button click about to be handled is the tail end of a
   * press-and-hold, which has already been answered by opening the MOC menu.
   * @returns {Boolean} True if the click should be ignored
   * @private
   */
  _consumeSuppressedBrowserClick() {
    if (this._suppressBrowserClick) {
      this._suppressBrowserClick = false;
      return true;
    }
    return false;
  }

  /**
   * Handler for pointerdown event on component browser buttons.
   * Initiates drag-and-drop from browser to canvas.
   * @param {TrackData} track - The track data for the component
   * @param {PointerEvent} event - The pointer event
   */
  _onBrowserButtonPointerDown(track, event) {
    if (event.pointerType !== 'mouse') {
      LayoutController.browserMobileClick = true;
      return;
    }
    
    if (event.button !== 0 || !event.isPrimary) {
      return;
    }

    event.preventDefault();
    LayoutController.browserDragButton = event.currentTarget;
    LayoutController.browserDragTrack = track;
    LayoutController.browserDragStartPos = { x: event.clientX, y: event.clientY };
    LayoutController.browserDragDistance = 0;

    LayoutController.boundBrowserDragMove = this._onBrowserDragMove.bind(this);
    LayoutController.boundBrowserDragEnd = this._onBrowserDragEnd.bind(this);
    document.addEventListener('pointermove', LayoutController.boundBrowserDragMove);
    document.addEventListener('pointerup', LayoutController.boundBrowserDragEnd);
    document.addEventListener('pointercancel', LayoutController.boundBrowserDragEnd);
  }

  /**
   * Handler for pointermove during browser button drag.
   * Creates ghost element and transitions to component drag when over canvas.
   * @param {PointerEvent} event - The pointer event
   */
  async _onBrowserDragMove(event) {
    if (!LayoutController.browserDragTrack || !LayoutController.browserDragStartPos) {
      return;
    }

    const clientX = event.clientX;
    const clientY = event.clientY;
    const dx = clientX - LayoutController.browserDragStartPos.x;
    const dy = clientY - LayoutController.browserDragStartPos.y;
    LayoutController.browserDragDistance = Math.sqrt(dx * dx + dy * dy);

    if (LayoutController.browserDragDistance >= DRAG_THRESHOLD) {
      if (!LayoutController.ghostElement) {
        const track = LayoutController.browserDragTrack;
        LayoutController.ghostElement = track.image.cloneNode(true);
        LayoutController.ghostElement.style.position = 'fixed';
        LayoutController.ghostElement.style.pointerEvents = 'none';
        LayoutController.ghostElement.style.opacity = '0.7';
        LayoutController.ghostElement.style.zIndex = '10000';
        LayoutController.ghostElement.style.width = track.image.width + 'px';
        LayoutController.ghostElement.style.height = track.image.height + 'px';
        document.body.appendChild(LayoutController.ghostElement);
      }

      if (LayoutController.ghostElement) {
        const ghostWidth = LayoutController.ghostElement.offsetWidth;
        const ghostHeight = LayoutController.ghostElement.offsetHeight;
        LayoutController.ghostElement.style.left = (clientX - ghostWidth / 2) + 'px';
        LayoutController.ghostElement.style.top = (clientY - ghostHeight / 2) + 'px';
      }

      // Check if cursor is over canvas but NOT over component browser
      const canvasContainer = document.getElementById('canvasContainer');
      const canvasRect = canvasContainer.getBoundingClientRect();
      const componentBrowser = document.getElementById('componentMenu');
      const browserRect = componentBrowser.getBoundingClientRect();

      const isOverCanvas = clientX >= canvasRect.left && 
                          clientX <= canvasRect.right && 
                          clientY >= canvasRect.top && 
                          clientY <= canvasRect.bottom;

      const isOverBrowser = clientX >= browserRect.left && 
                           clientX <= browserRect.right && 
                           clientY >= browserRect.top && 
                           clientY <= browserRect.bottom;

      if (isOverCanvas && !isOverBrowser) {
        event.preventDefault();
        document.removeEventListener('pointermove', LayoutController.boundBrowserDragMove);
        document.removeEventListener('pointerup', LayoutController.boundBrowserDragEnd);
        document.removeEventListener('pointercancel', LayoutController.boundBrowserDragEnd);

        const track = LayoutController.browserDragTrack;
        const syntheticEvent = {
          getLocalPosition: (container) => {
            const stageRect = canvasContainer.getBoundingClientRect();
            const globalX = clientX - stageRect.left;
            const globalY = clientY - stageRect.top;
            return container.toLocal({ x: globalX, y: globalY });
          }
        };

        let a = syntheticEvent.getLocalPosition(this.#currentLayer);
        if (!Assets.cache.has(track.alias)) {
          await Assets.load(track.alias);
        }
        const newComponent = new Component(track, {x: a.x, y: a.y, angle: 0}, this.currentLayer, {});
        
        if (newComponent) {
          newComponent.deleteCollisionTree();
          newComponent.insertCollisionTree();
          this.#currentLayer.addChild(newComponent);
          this._hideSelectionToolbar();
          this.hideFileMenu();

          // TODO: See if there is a way to reduce the code duplication with onDragStart
          LayoutController.dragTarget = newComponent;
          LayoutController.dragDistance = 0;
          LayoutController.dragIsNewComponent = 'add';
          newComponent.alpha = 0.5;
          newComponent.isDragging = false;
          newComponent.dragStartConnection = null;
          
          // Find the closest connection to the start of dragging
          let closestDistance = Infinity;
          for (let connection of newComponent.connections) {
            let distance = connection.getPose().subtract({...a, angle: 0}).magnitude();
            if (newComponent.dragStartConnection === null || distance < closestDistance) {
              closestDistance = distance;
              newComponent.dragStartConnection = connection;
            }
          }
          
          // Calculate dragStartPos and dragStartOffset based on component type
          if (newComponent.dragStartConnection) {
            let b = newComponent.dragStartConnection.getPose();
            newComponent.dragStartPos = b.subtract({...a, angle: 0});
            newComponent.dragStartOffset = newComponent.getPose().subtract(b);
          } else if (newComponent.baseData.type === DataTypes.TRACK) {
            newComponent.dragStartPos = newComponent.getPose().subtract({x: newComponent.width / 2, y: newComponent.height / 2, angle: 0}).subtract({...a, angle: 0});
            newComponent.dragStartOffset = new Pose(newComponent.width / 2, newComponent.height / 2, 0);
          } else if (newComponent.baseData.type === DataTypes.BASEPLATE || newComponent.baseData.type === DataTypes.TILEABLE) {
            newComponent.dragStartPos = newComponent.getPose().subtract({x: newComponent.componentWidth / 2, y: newComponent.componentHeight / 2, angle: 0}).subtract({...a, angle: 0});
            newComponent.dragStartOffset = new Pose(newComponent.componentWidth / 2, newComponent.componentHeight / 2, 0);
          } else {
            newComponent.dragStartPos = newComponent.getPose().subtract({...a, angle: 0});
            newComponent.dragStartOffset = new Pose(0, 0, 0);
          }
          
          newComponent.deleteCollisionTree();
          window.app.stage.on('pointermove', LayoutController.onDragMove);
          window.app.stage.on('pointerupoutside', LayoutController.onDragEnd);
        }

        if (LayoutController.ghostElement) {
          LayoutController.ghostElement.remove();
          LayoutController.ghostElement = null;
        }

        LayoutController.browserDragButton = null;
        LayoutController.browserDragTrack = null;
        LayoutController.browserDragDistance = 0;
        LayoutController.browserDragStartPos = null;
        LayoutController.boundBrowserDragMove = null;
        LayoutController.boundBrowserDragEnd = null;
      }
    }
  }

  /**
   * Handler for pointerup during browser button drag.
   * Cleans up drag state and treats as click if threshold not met.
   * @param {PointerEvent} event - The pointer event
   */
  _onBrowserDragEnd(event) {
    document.removeEventListener('pointermove', LayoutController.boundBrowserDragMove);
    document.removeEventListener('pointerup', LayoutController.boundBrowserDragEnd);
    document.removeEventListener('pointercancel', LayoutController.boundBrowserDragEnd);

    if (LayoutController.browserDragDistance < DRAG_THRESHOLD && LayoutController.browserDragTrack) {
      if (LayoutController.browserDragTrack.type === DataTypes.TILEABLE) {
        this.showCreateCustomComponentDialog(LayoutController.browserDragTrack.type, false, LayoutController.browserDragTrack.name);
      } else if (LayoutController.browserDragTrack.type === DataTypes.PHOTO) {
        this.showPhotoDialog(false);
      } else {
        this.addComponent(LayoutController.browserDragTrack, true);
      }
    }

    if (LayoutController.ghostElement) {
      LayoutController.ghostElement.remove();
      LayoutController.ghostElement = null;
    }

    LayoutController.browserDragButton = null;
    LayoutController.browserDragTrack = null;
    LayoutController.browserDragDistance = 0;
    LayoutController.browserDragStartPos = null;
    LayoutController.boundBrowserDragMove = null;
    LayoutController.boundBrowserDragEnd = null;
  }

  /**
   * Add a new component to the current layer.
   * @param {TrackData} track 
   * @param {Boolean} [checkConnections] Whether to check for open connections near the new component
   * @param {ComponentOptions} [options] Additional options for the component
   */
  async addComponent(track, checkConnections = false, options = {}) {
    if (!Assets.cache.has(track.alias)) {
      await Assets.load(track.alias);
    }
    if (track.type === DataTypes.PHOTO && !Assets.cache.has('photoOutlineSvg')) {
      await Assets.load({ alias: 'photoOutlineSvg', src: 'photo-outline.svg', data: { parseAsGraphicsContext: true } });
    }
    console.log("Create component: " + track.alias);
    var newComp = null;
    if (LayoutController.selectedComponent) {
      newComp = Component.fromComponent(track, LayoutController.selectedComponent, this.currentLayer, options);
      if (newComp == null) {
        return;
      }
    } else {
      let newPos = this._newComponentPosition(track, 0, options);
      newComp = new Component(track, newPos, this.currentLayer, options);
    }
    this.currentLayer.addChild(newComp);
    if (checkConnections) {
      let openConnections = newComp.getOpenConnections();
      if (openConnections.length < newComp.connections.length) {
        openConnections.forEach((openCon) => {
          this.currentLayer.findMatchingConnection(openCon, true);
        });
      }
    }
    this.undoManager.record({
      type: 'add',
      data: { componentUuid: newComp.uuid, layerUuid: this.currentLayer.uuid }
    });
    LayoutController.selectComponent(newComp);
  }

  /**
   * Get the position for a new component based on the base data.
   * @param {TrackData} baseData
   * @param {Number} [angle=0] Angle to have the new component rotated to.
   * @param {ComponentOptions} [options] Component options; width/height here take precedence over baseData.
   * @return {Pose} The position and angle for the new component.
   */
  _newComponentPosition(baseData, angle = 0, options = {}) {
    const screenCenter = { x: this.app.screen.width / 2, y: this.app.screen.height / 2 };
    const layerCenter = this.#currentLayer.toLocal(screenCenter);
    const snapToSize = this.config.snapToSize;

    if ((baseData.connections?.length ?? 0) > 0) {
      /** @type {Pose} */
      let connectionPos = { x: layerCenter.x, y: layerCenter.y, angle: angle };
      if (snapToSize > 0) {
        connectionPos.x = Math.round(connectionPos.x / snapToSize) * snapToSize;
        connectionPos.y = Math.round(connectionPos.y / snapToSize) * snapToSize;
      }
      let newPos = baseData.connections[0].vector.getStartPosition(connectionPos);
      newPos.x = Math.fround(newPos.x);
      newPos.y = Math.fround(newPos.y);
      newPos.angle = angle;
      return newPos;
    } else {
      /** @type {Pose} */
      let newPos = { x: layerCenter.x, y: layerCenter.y, angle: angle };
      if (snapToSize > 0) {
        const width = options.width ?? baseData.width ?? Assets.get(baseData.alias)?.width ?? 0;
        const height = options.height ?? baseData.height ?? Assets.get(baseData.alias)?.height ?? 0;
        if (width > 0 && height > 0) {
          const snapped = LayoutController._snapCenterByAABB(layerCenter, width, height, angle, snapToSize);
          newPos.x = snapped.x;
          newPos.y = snapped.y;
        } else {
          newPos.x = Math.round(layerCenter.x / snapToSize) * snapToSize;
          newPos.y = Math.round(layerCenter.y / snapToSize) * snapToSize;
        }
      }
      return newPos;
    }
  }

  /**
   * Snap a center position so that the axis-aligned bounding box of a rectangular
   * component (of the given unrotated width/height, rotated by `angle`) has its
   * top-left corner on the grid. Works for any rotation because the AABB widens/
   * shortens based on rotation.
   * @param {{x: Number, y: Number}} center Unsnapped center position.
   * @param {Number} width Unrotated width of the component.
   * @param {Number} height Unrotated height of the component.
   * @param {Number} angle Rotation angle in radians.
   * @param {Number} gridSize Grid cell size to snap to.
   * @returns {{x: Number, y: Number}} The snapped center position.
   */
  static _snapCenterByAABB(center, width, height, angle, gridSize) {
    const cosA = Math.abs(Math.cos(angle));
    const sinA = Math.abs(Math.sin(angle));
    const halfW = (cosA * width + sinA * height) / 2;
    const halfH = (sinA * width + cosA * height) / 2;
    return {
      x: Math.round((center.x - halfW) / gridSize) * gridSize + halfW,
      y: Math.round((center.y - halfH) / gridSize) * gridSize + halfH,
    };
  }

  initCustomComponentUI() {
    document.getElementById('createComponentDialog').addEventListener('click', this.onCreateCustomComponent.bind(this));
    document.getElementById('saveComponentDialog').addEventListener('click', this.onSaveCustomComponent.bind(this));
    const componentWidthNode = document.getElementById('componentWidth');
    const componentHeightNode = document.getElementById('componentHeight');
    const componentTextNode = document.getElementById('componentText');
    const componentBorderColor = document.getElementById('componentBorderColor');
    const componentColorFilter = document.getElementById('componentColorFilter');
    const shapeSelectRectangle = document.getElementById('shapeSelectRectangle');
    const shapeSelectCircle = document.getElementById('shapeSelectCircle');
    shapeSelectRectangle.addEventListener('click', () => {
      document.getElementById('componentShape').value = 'rectangle';
      componentHeightNode.parentElement.parentElement.parentElement.classList.remove('hidden');
      document.getElementById('circleTypeSelector').classList.add('hidden');
      document.getElementById('percentageConfiguration').classList.add('hidden');
    });
    shapeSelectCircle.addEventListener('click', () => {
      document.getElementById('componentShape').value = 'circle';
      componentHeightNode.parentElement.parentElement.parentElement.classList.add('hidden');
      document.getElementById('circleTypeSelector').classList.remove('hidden');
      document.getElementById('circleTypeFull').classList.add('active');
      document.getElementById('circleTypePartial').classList.remove('active');
      document.getElementById('percentageConfiguration').classList.add('hidden');
    });
    componentWidthNode.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        if (document.getElementById('newCustomComponentDialog').classList.contains('editing')) {
          this.onSaveCustomComponent();
        } else {
          this.onCreateCustomComponent();
        }
      }
      if (event.key === 'Escape') {
        ui("#newCustomComponentDialog");
      }
      event.stopPropagation();
    });
    componentWidthNode.addEventListener('input', (event) => {
      if (event.target.value.length > 0) {
        event.target.parentElement.classList.remove('invalid');
      }
    });
    componentHeightNode.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        if (document.getElementById('newCustomComponentDialog').classList.contains('editing')) {
          this.onSaveCustomComponent();
        } else {
          this.onCreateCustomComponent();
        }
      }
      if (event.key === 'Escape') {
        ui("#newCustomComponentDialog");
      }
      event.stopPropagation();
    });
    componentHeightNode.addEventListener('input', (event) => {
      if (event.target.value.length > 0) {
        event.target.parentElement.classList.remove('invalid');
      }
    });
    componentTextNode.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        if (document.getElementById('newCustomComponentDialog').classList.contains('editing')) {
          this.onSaveCustomComponent();
        } else {
          this.onCreateCustomComponent();
        }
      }
      if (event.key === 'Escape') {
        ui("#newCustomComponentDialog");
      }
      event.stopPropagation();
    });
    componentTextNode.addEventListener('input', (event) => {
      if (event.target.value.length > 0) {
        event.target.parentElement.classList.remove('invalid');
      }
    });
    const colors = ["aqua", "black", "blue", "bright green", "brown", "dark azure", "dark bluish gray", "dark green", "dark orange", "dark pink", "dark red", "dark tan", "green", "light bluish gray", "lilac", "lime", "medium nougat", "olive green", "orange", "red", "tan", "white", "yellow"];
    const colorMenu = document.getElementById('componentColorMenu');
    colors.forEach((color) => {
      let menuItem = document.createElement('li');
      let itemIcon = document.createElement('i');
      itemIcon.className = `fill lego${color.replaceAll(' ', '')}`;
      itemIcon.setAttribute('data-ui', '#componentColorMenu');
      menuItem.innerText = color.split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
      menuItem.prepend(itemIcon);
      menuItem.setAttribute('data-ui', '#componentColorMenu');
      menuItem.addEventListener('click', (e) => {
        e.stopImmediatePropagation();
        this.selectComponentColor(color);
      });
      colorMenu.appendChild(menuItem);
    });
    componentColorFilter.addEventListener('input', this.filterComponentColors.bind(this));
    componentColorFilter.addEventListener('keydown', (event) => {
      event.stopPropagation();
    });
    document.getElementById('componentColorClear').addEventListener('click', () => {
      componentColorFilter.value = '';
      componentColorFilter.classList.remove('hasInput');
      this.filterComponentColors();
    });
    componentBorderColor.addEventListener('change', (event) => {
      componentBorderColor.previousElementSibling?.style.setProperty('--component-border-color', event.currentTarget.value);
    });

    const circleTypeFull = document.getElementById('circleTypeFull');
    const circleTypePartial = document.getElementById('circleTypePartial');
    const percentageConfiguration = document.getElementById('percentageConfiguration');
    const circlePercentageSlider = document.getElementById('circlePercentageSlider');
    const circlePreview = document.getElementById('circlePreview');

    circleTypeFull.addEventListener('click', () => {
      circleTypeFull.classList.add('active');
      circleTypePartial.classList.remove('active');
      percentageConfiguration.classList.add('hidden');
    });

    circleTypePartial.addEventListener('click', () => {
      circleTypePartial.classList.add('active');
      circleTypeFull.classList.remove('active');
      percentageConfiguration.classList.remove('hidden');
      window.ui();
    });

    circlePercentageSlider.addEventListener('input', (event) => {
      const percentage = parseInt(event.target.value);
      circlePreview.value = percentage;
    });
  }

  /**
   * Called when the user selects a color for a custom component.
   * @param {String} color The name of the color to select, e.g. "green", "red", etc.
   */
  selectComponentColor(color) {
    let icon = document.getElementById('componentColorSelect');
    let input = document.getElementById('componentColorName');
    icon.setAttribute('data-color', color.replaceAll(' ', ''));
    input.value = color.split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
    document.getElementById('componentColorFilter').value = '';
    this.filterComponentColors();
    document.getElementById('componentColorMenu').classList.remove('active');
  }

  filterComponentColors() {
    const colorArray = [... document.querySelectorAll('#componentColorMenu li:nth-child(n+2)')];
    const filter = document.getElementById('componentColorFilter').value.toLowerCase();
    colorArray.forEach((item) => {
      if (filter.length === 0 || item.innerText.toLowerCase().includes(filter)) {
        item.classList.remove('hidden');
      } else {
        item.classList.add('hidden');
      }
    });
    if (filter.trim().length === 0) {
      document.getElementById('componentColorFilter').classList.remove('hasInput');
    } else {
      document.getElementById('componentColorFilter').classList.add('hasInput');
    }
  }

  initStructureColorUI() {
    const grid = document.getElementById('structureColorGrid');
    if (!grid) return;
    const colors = ["aqua", "black", "blue", "bright green", "brown", "dark azure",
      "dark bluish gray", "dark green", "dark orange", "dark pink", "dark red",
      "dark tan", "green", "light bluish gray", "lilac", "lime", "medium nougat",
      "olive green", "orange", "red", "tan", "white", "yellow"];

    const noneItem = document.createElement('div');
    noneItem.className = 'bp-color-item bp-none';
    noneItem.dataset.hex = '';
    noneItem.innerHTML = '<i>block</i>';
    noneItem.title = 'None';
    noneItem.addEventListener('click', () => {
      grid.querySelectorAll('.bp-color-item').forEach(el => el.classList.remove('selected'));
      noneItem.classList.add('selected');
      this.#selectedStructureColor = '';
    });
    grid.appendChild(noneItem);

    colors.forEach((color) => {
      const hex = ColorNameToHex[color];
      const item = document.createElement('div');
      item.className = 'bp-color-item';
      item.style.backgroundColor = hex;
      item.dataset.hex = hex.toLowerCase();
      item.title = color.split(' ').map(w => w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
      const checkIcon = document.createElement('i');
      checkIcon.textContent = 'check';
      const r = parseInt(hex.slice(1, 3), 16);
      const g = parseInt(hex.slice(3, 5), 16);
      const b = parseInt(hex.slice(5, 7), 16);
      checkIcon.style.color = (r * 299 + g * 587 + b * 114) / 1000 < 128 ? '#ffffff' : '#000000';
      item.appendChild(checkIcon);
      item.addEventListener('click', () => {
        grid.querySelectorAll('.bp-color-item').forEach(el => el.classList.remove('selected'));
        item.classList.add('selected');
        this.#selectedStructureColor = hex.toLowerCase();
      });
      grid.appendChild(item);
    });

    document.getElementById('saveStructureColor').addEventListener('click',
      this.onSaveStructureColor.bind(this));
  }

  showStructureColorDialog() {
    const comp = LayoutController.selectedComponent;
    if (!comp || comp.locked) return;
    const currentColor = comp.baseplateColor;
    this.#selectedStructureColor = currentColor ?? '';

    const grid = document.getElementById('structureColorGrid');
    grid.querySelectorAll('.bp-color-item').forEach(el => {
      el.classList.remove('selected');
      if (currentColor && el.dataset.hex === currentColor.toLowerCase()) {
        el.classList.add('selected');
      } else if (!currentColor && el.dataset.hex === '') {
        el.classList.add('selected');
      }
    });

    ui("#structureColorDialog");
  }

  onSaveStructureColor() {
    const comp = LayoutController.selectedComponent;
    if (!comp || comp.locked) return;
    const layer = comp.layer || comp.parent;
    const previousState = comp.serialize();
    const childIndex = layer ? layer.children.indexOf(comp) : -1;
    comp.baseplateColor = this.#selectedStructureColor;
    this.undoManager.record({
      type: 'edit',
      data: { componentUuid: comp.uuid, layerUuid: layer?.uuid, previousState, childIndex }
    });
    this._positionSelectionToolbar();
    ui("#structureColorDialog");
  }

  /**
   * Show the create custom component dialog.
   * @param {DataTypes} type The type of the component to create.
   * @param {Boolean} [editing] Whether this is called while editing an existing custom component. Defaults to false
   * @param {String} [componentName] The name of the component. Defaults to an empty string.
   */
  showCreateCustomComponentDialog(type, editing=false, componentName = '') {
    const componentWidthNode = document.getElementById('componentWidth');
    const componentHeightNode = document.getElementById('componentHeight');
    const componentTextNode = document.getElementById('componentText');
    const componentSizeUnits = document.getElementById('componentSizeUnits');
    const componentBorderColor = document.getElementById('componentBorderColor');
    const componentShapeSelect = document.getElementById('componentShapeSelect');
    const componentColorSelect = document.getElementById('componentColorSelect');
    const componentShape = document.getElementById('componentShape');
    const circleTypeSelector = document.getElementById('circleTypeSelector');
    const percentageConfiguration = document.getElementById('percentageConfiguration');
    const circlePercentageSlider = document.getElementById('circlePercentageSlider');
    const circlePreview = document.getElementById('circlePreview');
    const circleTypeFull = document.getElementById('circleTypeFull');
    const circleTypePartial = document.getElementById('circleTypePartial');
    this.#customComponentType = type;
    const typeName = type.charAt(0).toUpperCase() + type.slice(1);
    if (editing) {
      let title = componentName ? `Edit ${componentName}` : `Edit Custom ${typeName}`;
      document.getElementById('componentDialogTitle').innerText = title;
      document.getElementById('newCustomComponentDialog').classList.add('editing');
      componentShapeSelect.classList.add('hidden');
    } else {
      let title = componentName ? `New ${componentName}` : `New Custom ${typeName}`;
      document.getElementById('componentDialogTitle').innerText = title;
      document.getElementById('newCustomComponentDialog').classList.remove('editing');
      componentShapeSelect.children[0].classList.add('active');
      componentShapeSelect.children[1].classList.remove('active');
      componentShape.value = 'rectangle';
    }
    componentHeightNode.value = '';
    componentWidthNode.value = '';
    componentTextNode.value = '';
    if (editing) {
      componentTextNode.value = LayoutController.selectedComponent.text ?? '';
    }
    if (type === DataTypes.TILEABLE) {
      componentWidthNode.nextElementSibling.textContent = 'Width in studs (e.g. 4)';
      componentHeightNode.nextElementSibling.textContent = 'Height in studs (e.g. 4)';
    } else {
      componentWidthNode.nextElementSibling.textContent = 'Component Width';
      componentHeightNode.nextElementSibling.textContent = 'Component Height';
    }
    document.getElementById('componentWidthError').innerText = '';
    document.getElementById('componentSizeUnitsError').innerText = '';
    document.getElementById('componentHeightError').innerText = '';
    document.getElementById('componentTextError').innerText = '';
    document.getElementById('componentFontSizeError').innerText = '';
    document.getElementById('componentFontError').innerText = '';
    document.getElementById('componentColorError').innerText = '';
    document.getElementById('componentColorFilter').value = '';
    componentSizeUnits.selectedIndex = 0;
    this.filterComponentColors();
    componentWidthNode.parentElement.classList.remove('invalid');
    componentHeightNode.parentElement.classList.remove('invalid');
    componentTextNode.parentElement.classList.remove('invalid');
    document.getElementById('componentShapeOptions').classList.add('hidden');
    componentBorderColor.value = '#000000';
    componentBorderColor.nextElementSibling.value = '#000000';
    componentBorderColor.previousElementSibling?.style.setProperty('--component-border-color', '#000000');
    document.getElementById('componentOpacity').value = 100;
    document.getElementById('componentBorder').checked = false;
    circleTypeSelector.classList.add('hidden');
    percentageConfiguration.classList.add('hidden');
    circleTypeFull.classList.add('active');
    circleTypePartial.classList.remove('active');
    circlePercentageSlider.value = DEFAULT_CIRCLE_PERCENTAGE;
    circlePreview.value = DEFAULT_CIRCLE_PERCENTAGE;

    let color = "black";
    if (type === DataTypes.TEXT) {
      componentTextNode.parentElement.classList.remove('hidden');
      componentWidthNode.parentElement.parentElement.parentElement.classList.add('hidden');
      componentHeightNode.parentElement.parentElement.parentElement.classList.add('hidden');
      componentWidthNode.autofocus = false;
      componentTextNode.autofocus = true;
      let font = 0;
      let fontSize = 7;
      if (editing) {
        font = getOptionIndexByValue('componentFont', LayoutController.selectedComponent.font, 0);
        fontSize = getOptionIndexByValue('componentFontSize', (LayoutController.selectedComponent.fontSize / 20).toString(), 7);
      }
      componentShapeSelect.classList.add('hidden');
      document.getElementById('componentFont').selectedIndex = font;
      document.getElementById('componentFontSize').selectedIndex = fontSize;
      document.getElementById('componentFontOptions').classList.remove('hidden');
    } else {
      componentTextNode.parentElement.classList.add('hidden');
      componentTextNode.autofocus = false;
      componentWidthNode.parentElement.parentElement.parentElement.classList.remove('hidden');
      componentHeightNode.parentElement.parentElement.parentElement.classList.remove('hidden');
      componentWidthNode.autofocus = true;
      componentHeightNode.parentElement.classList.remove('hidden');
      color = "green";
      document.getElementById('componentFontOptions').classList.add('hidden');
      if (type === DataTypes.BASEPLATE || type === DataTypes.TILEABLE) {
        if (editing) {
          componentHeightNode.value = (LayoutController.selectedComponent.componentHeight / 16).toString();
          componentWidthNode.value = (LayoutController.selectedComponent.componentWidth / 16).toString();
        }
        componentSizeUnits.parentElement.parentElement.classList.add('hidden');
        componentWidthNode.parentElement.parentElement.classList.remove('s8');
        componentHeightNode.parentElement.parentElement.classList.remove('s8');
        componentWidthNode.parentElement.parentElement.classList.add('s12');
        componentHeightNode.parentElement.parentElement.classList.add('s12');
        componentShapeSelect.classList.add('hidden');
      } else {
        if (editing) {
          let units = LayoutController.selectedComponent.units;
          componentSizeUnits.selectedIndex = getOptionIndexByValue('componentSizeUnits', units, 0);
          let multiplier = 16;
          if (units === 'centimeters') {
            multiplier = 20; // 1 cm = 20 pixels
          } else if (units === 'millimeters') {
            multiplier = 2; // 1 mm = 2 pixels
          } else if (units === 'inches') {
            multiplier = 51.2; // 1 inch = 51.2 pixels
          } else if (units === 'feet') {
            multiplier = 614.4; // 1 foot = 614.4 pixels
          }
          componentShape.value = LayoutController.selectedComponent.shape ?? 'rectangle';
          if (componentShape.value === 'circle') {
            componentHeightNode.parentElement.parentElement.parentElement.classList.add('hidden');
            circleTypeSelector.classList.remove('hidden');
            const existingPercentage = LayoutController.selectedComponent.circlePercentage;
            if (existingPercentage !== null && existingPercentage !== undefined) {
              circleTypeFull.classList.remove('active');
              circleTypePartial.classList.add('active');
              percentageConfiguration.classList.remove('hidden');
              circlePercentageSlider.value = existingPercentage;
              circlePreview.value = existingPercentage;
            } else {
              circleTypeFull.classList.add('active');
              circleTypePartial.classList.remove('active');
              percentageConfiguration.classList.add('hidden');
            }
          }
          componentHeightNode.value = Math.round(LayoutController.selectedComponent.componentHeight / multiplier).toString();
          componentWidthNode.value = Math.round(LayoutController.selectedComponent.componentWidth / multiplier).toString();
          let opacity = Math.min(
            Math.round((LayoutController.selectedComponent.opacity ?? 1) * 100),
            100
          );
          document.getElementById('componentOpacity').value = opacity;
          if (LayoutController.selectedComponent.outlineColor !== void 0) {
            document.getElementById('componentBorder').checked = true;
            let outlineColor = LayoutController.selectedComponent.outlineColor;
            componentBorderColor.value = outlineColor;
            componentBorderColor.nextElementSibling.value = outlineColor;
            componentBorderColor.previousElementSibling?.style.setProperty('--component-border-color', outlineColor);
          }
        } else {
          componentShapeSelect.classList.remove('hidden');
        }
        componentSizeUnits.parentElement.parentElement.classList.remove('hidden');
        componentWidthNode.parentElement.parentElement.classList.remove('s12');
        componentHeightNode.parentElement.parentElement.classList.remove('s12');
        componentWidthNode.parentElement.parentElement.classList.add('s8');
        componentHeightNode.parentElement.parentElement.classList.add('s8');
        document.getElementById('componentShapeOptions').classList.remove('hidden');
      }
    }
    if (type === DataTypes.TILEABLE) {
      componentColorSelect.classList.add('hidden');
    } else {
      if (editing) {
        color = HexToColorName[LayoutController.selectedComponent.color] ?? 'black';
      }
      componentColorSelect.classList.remove('hidden');
      componentColorSelect.setAttribute('data-color', color.replaceAll(' ', ''));
      document.getElementById('componentColorName').value = color.split(' ').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
    }
    ui("#newCustomComponentDialog");
  }

  /** Initializes event listeners for the random trees dialog inputs. */
  initRandomTreesUI() {
    const componentWidthNode = document.getElementById('randomTreesWidth');
    const componentHeightNode = document.getElementById('randomTreesHeight');
    document.getElementById('createRandomTrees').addEventListener('click', this.onCreateRandomTrees.bind(this));
    const randomTreesDensity = document.getElementById('randomTreesDensity');
    const randomTreesDensityLabel = document.getElementById('randomTreesDensityLabel');
    if (randomTreesDensity && randomTreesDensityLabel) {
      randomTreesDensity.addEventListener('input', (event) => {
        const val = -1.0 * parseFloat(event.target.value);
        if (val <= 0.8) randomTreesDensityLabel.textContent = 'Very Dense';
        else if (val <= 1.1) randomTreesDensityLabel.textContent = 'Dense';
        else if (val <= 1.5) randomTreesDensityLabel.textContent = 'Normal';
        else randomTreesDensityLabel.textContent = 'Sparse';
      });
      randomTreesDensity.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          this.onCreateRandomTrees();
        }
        if (event.key === 'Escape') {
          ui("#randomTreesDialog");
        }
        event.stopPropagation();
      });
    }
    componentWidthNode.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        this.onCreateRandomTrees();
      }
      if (event.key === 'Escape') {
        ui("#randomTreesDialog");
      }
      event.stopPropagation();
    });
    componentWidthNode.addEventListener('input', (event) => {
      if (event.target.value.length > 0) {
        event.target.parentElement.classList.remove('invalid');
      }
    });
    componentHeightNode.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        this.onCreateRandomTrees();
      }
      if (event.key === 'Escape') {
        ui("#randomTreesDialog");
      }
      event.stopPropagation();
    });
    componentHeightNode.addEventListener('input', (event) => {
      if (event.target.value.length > 0) {
        event.target.parentElement.classList.remove('invalid');
      }
    });
  }

  /** Opens the random trees dialog with default values. */
  showRandomTreesDialog() {
    document.getElementById('randomTreesWidth').value = '32';
    document.getElementById('randomTreesHeight').value = '32';
    document.getElementById('randomTreesDensity').value = '-1.2';
    document.getElementById('randomTreesDensityLabel').textContent = 'Normal';
    ui("#randomTreesDialog");
  }

  /** Validates inputs and triggers random tree generation from the dialog. */
  onCreateRandomTrees() {
    const width = parseInt(document.getElementById('randomTreesWidth').value);
    const height = parseInt(document.getElementById('randomTreesHeight').value);
    const density = -1.0 * parseFloat(document.getElementById('randomTreesDensity').value);
    if (!width || width < 1 || !height || height < 1) {
      showSnackbar('Please enter valid dimensions.');
      return;
    }
    ui("#randomTreesDialog");
    this.generateRandomTrees(width, height, density);
  }

  /**
   * Generates a random forest of tree components within the specified area.
   * @param {number} widthStuds - Width of the area in studs.
   * @param {number} heightStuds - Height of the area in studs.
   * @param {number} density - Spacing factor; 0.5 (very dense) to 2.0 (very sparse).
   */
  async generateRandomTrees(widthStuds, heightStuds, density) {
    const trees = this.trackData.bundles[0].assets.filter(a => a.isTree === 1);
    if (trees.length === 0) return;

    await Promise.all(trees.map(t => {
      if (!Assets.cache.has(t.alias)) return Assets.load(t.alias);
    }));

    const pixelWidth = widthStuds * 16;
    const pixelHeight = heightStuds * 16;
    const snapToSize = this.config.snapToSize || 16;

    const screenCenter = { x: this.app.screen.width / 2, y: this.app.screen.height / 2 };
    const center = this.currentLayer.toLocal(screenCenter);
    const originX = Math.round((center.x - pixelWidth / 2) / snapToSize) * snapToSize;
    const originY = Math.round((center.y - pixelHeight / 2) / snapToSize) * snapToSize;

    const positions = [];
    for (let x = originX; x < originX + pixelWidth; x += snapToSize) {
      for (let y = originY; y < originY + pixelHeight; y += snapToSize) {
        positions.push({ x, y });
      }
    }

    const placed = [];
    const placedCircles = [];

    const spacing = density > 1.0 ? (density - 1.0) : 0;
    const overlapFraction = density < 1.0 ? (1.0 - density) / 2 : 0;

    const passes = [{ pool: trees, distMultiplier: 1 + spacing - overlapFraction }];
    if (density <= 0.7) {
      const minWidth = Math.min(...trees.map(t => t.width));
      passes.push({ pool: trees.filter(t => t.width === minWidth), distMultiplier: 1 - overlapFraction });
    }

    this.undoManager.suppress();

    try {
      for (const pass of passes) {
        for (let i = positions.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          [positions[i], positions[j]] = [positions[j], positions[i]];
        }

        for (const pos of positions) {
          const selectedTree = pass.pool[Math.floor(Math.random() * pass.pool.length)];
          const radius = selectedTree.width / 2;

          if (pos.x - radius < originX || pos.x + radius > originX + pixelWidth ||
              pos.y - radius < originY || pos.y + radius > originY + pixelHeight) {
            continue;
          }

          const offset = (Math.round(selectedTree.width / snapToSize) % 2 === 1) ? snapToSize / 2 : 0;
          let fits = true;
          for (const existing of placedCircles) {
            const dx = pos.x + offset - existing.x;
            const dy = pos.y + offset - existing.y;
            const distSq = dx * dx + dy * dy;
            const minDist = (radius + existing.radius) * pass.distMultiplier;
            if (distSq < minDist * minDist) {
              fits = false;
              break;
            }
          }

          if (!fits) continue;

          const angles = [0, Math.PI / 2, Math.PI, Math.PI * 1.5];
          const angle = angles[Math.floor(Math.random() * 4)];
          const comp = new Component(selectedTree, new Pose(pos.x + offset, pos.y + offset, angle), this.currentLayer);
          comp.flipped = (Math.random() < 0.5);
          this.currentLayer.addChild(comp);

          placed.push(comp);
          placedCircles.push({ x: pos.x + offset, y: pos.y + offset, radius });
        }
      }
    } finally {
      this.undoManager.unsuppress();
    }

    if (placed.length === 0) {
      showSnackbar('Area too small to fit any trees.', 'error');
      return;
    }

    const group = new ComponentGroup(false);
    for (const comp of placed) {
      group.addComponent(comp);
    }
    group.insertCollisionTree();

    this.undoManager.record({
      type: 'duplicate_group',
      data: {
        componentUuids: placed.map(c => c.uuid),
        layerUuid: this.currentLayer.uuid
      }
    });

    LayoutController.selectComponent(group);
  }

  onCreateCustomComponent() {
    const componentWidthNode = document.getElementById('componentWidth');
    const componentHeightNode = document.getElementById('componentHeight');
    const componentTextNode = document.getElementById('componentText');
    let componentWidth = componentWidthNode.value;
    let componentHeight = componentHeightNode.value;
    let componentText = componentTextNode.value.trim();
    let componentColor = window.getComputedStyle(document.getElementById('componentColorSelect').children[0]).getPropertyValue('color');
    let componentShape = document.getElementById('componentShape').value;
    /** @type {ComponentOptions} */
    let options = {
      color: componentColor
    }
    if (this.#customComponentType !== DataTypes.TEXT) {
      if (componentWidth.length === 0 || isNaN(componentWidth) || componentWidth <= 0) {
        document.getElementById('componentWidthError').innerText = "Width must be a positive number";
        componentWidthNode.parentElement.classList.add('invalid');
        componentWidthNode.focus();
        return;
      }
      if (componentShape === 'rectangle' && (componentHeight.length === 0 || isNaN(componentHeight) || componentHeight <= 0)) {
        document.getElementById('componentHeightError').innerText = "Height must be a positive number";
        componentHeightNode.parentElement.classList.add('invalid');
        componentHeightNode.focus();
        return;
      }
      let multiplier = 16; // 1 stud = 16 pixels
      let units = document.getElementById('componentSizeUnits').value;
      if (units === 'centimeters') {
        multiplier = 20; // 1 cm = 20 pixels
      } else if (units === 'millimeters') {
        multiplier = 2; // 1 mm = 2 pixels
      } else if (units === 'inches') {
        multiplier = 51.2; // 1 inch = 51.2 pixels
      } else if (units === 'feet') {
        multiplier = 614.4; // 1 foot = 614.4 pixels
      }
      options.width = parseInt(componentWidth) * multiplier;
      if (componentShape === 'rectangle') {
        options.height = parseInt(componentHeight) * multiplier;
      }
      options.units = units;
      if (this.#customComponentType === DataTypes.SHAPE) {
        if (document.getElementById('componentBorder').checked) {
          options.outlineColor = document.getElementById('componentBorderColor').value;
        }
        let opacity = parseInt(document.getElementById('componentOpacity').value);
        if (opacity >= 0 && opacity <= 100) {
          options.opacity = opacity / 100;
        }
        options.shape = componentShape;

        if (componentShape === 'circle') {
          const circleTypePartial = document.getElementById('circleTypePartial');
          if (circleTypePartial.classList.contains('active')) {
            const circlePercentageSlider = document.getElementById('circlePercentageSlider');
            let percentage = parseInt(circlePercentageSlider.value);
            if (percentage >= 5 && percentage <= 95) {
              options.circlePercentage = percentage;
            } else {
              options.circlePercentage = DEFAULT_CIRCLE_PERCENTAGE;
            }
          }
        }
      }
    } else {
      if (componentText.length === 0) {
        document.getElementById('componentTextError').innerText = "Text cannot be empty";
        componentTextNode.parentElement.classList.add('invalid');
        componentTextNode.focus();
        return;
      }
      options.text = componentText;
      options.font = document.getElementById('componentFont').value;
      options.fontSize = parseInt(document.getElementById('componentFontSize').value) * 20;
    }
    let alias = this.#customComponentType !== DataTypes.TILEABLE ? this.#customComponentType : this.#selectedTileType;
    let track = this.trackData.bundles[0].assets.find((a) => a.alias === alias);
    this.addComponent(track, false, options);
    ui("#newCustomComponentDialog");
  }

  onSaveCustomComponent() {
    if (LayoutController.selectedComponent.locked) {
      return;
    }
    const comp = LayoutController.selectedComponent;
    const layer = comp.layer || comp.parent;
    const previousState = comp.serialize();
    const childIndex = layer ? layer.children.indexOf(comp) : -1;
    const componentWidthNode = document.getElementById('componentWidth');
    const componentHeightNode = document.getElementById('componentHeight');
    const componentTextNode = document.getElementById('componentText');
    let componentWidth = componentWidthNode.value;
    let componentHeight = componentHeightNode.value;
    let componentText = componentTextNode.value.trim();
    let componentShape = document.getElementById('componentShape').value;
    if (this.#customComponentType === DataTypes.TEXT) {
      if (componentText.length === 0) {
        document.getElementById('componentTextError').innerText = "Text cannot be empty";
        componentTextNode.parentElement.classList.add('invalid');
        componentTextNode.focus();
        return;
      }
      LayoutController.selectedComponent.text = componentText;
      LayoutController.selectedComponent.font = document.getElementById('componentFont').value;
      LayoutController.selectedComponent.fontSize = parseInt(document.getElementById('componentFontSize').value) * 20;
    } else {
      if (componentWidth.length === 0 || isNaN(componentWidth) || componentWidth <= 0) {
        document.getElementById('componentWidthError').innerText = "Width must be a positive number";
        componentWidthNode.parentElement.classList.add('invalid');
        componentWidthNode.focus();
        return;
      }
      if (componentShape === 'rectangle' && (componentHeight.length === 0 || isNaN(componentHeight) || componentHeight <= 0)) {
        document.getElementById('componentHeightError').innerText = "Height must be a positive number";
        componentHeightNode.parentElement.classList.add('invalid');
        componentHeightNode.focus();
        return;
      }
      let multiplier = 16;
      let units = 'studs';
      if (this.#customComponentType !== DataTypes.BASEPLATE) {
        units = document.getElementById('componentSizeUnits').value;
        if (units === 'centimeters') {
          multiplier = 20; // 1 cm = 20 pixels
        } else if (units === 'millimeters') {
          multiplier = 2; // 1 mm = 2 pixels
        } else if (units === 'inches') {
          multiplier = 51.2; // 1 inch = 51.2 pixels
        } else if (units === 'feet') {
          multiplier = 614.4; // 1 foot = 614.4 pixels
        }
      }
      LayoutController.selectedComponent.resize(
        parseInt(document.getElementById('componentWidth').value) * multiplier,
        parseInt(document.getElementById('componentHeight').value) * multiplier,
        units
      );
      if (this.#customComponentType === DataTypes.SHAPE) {
        if (document.getElementById('componentBorder').checked) {
          LayoutController.selectedComponent.outlineColor = document.getElementById('componentBorderColor').value;
        } else {
          LayoutController.selectedComponent.outlineColor = undefined;
        }
        let opacity = parseInt(document.getElementById('componentOpacity').value);
        if (opacity >= 0 && opacity <= 100) {
          LayoutController.selectedComponent.opacity = opacity / 100;
        }
        if (LayoutController.selectedComponent.shape === 'circle') {
          const circleTypePartial = document.getElementById('circleTypePartial');
          if (circleTypePartial.classList.contains('active')) {
            const circlePercentageSlider = document.getElementById('circlePercentageSlider');
            let percentage = parseInt(circlePercentageSlider.value);
            if (percentage >= 5 && percentage <= 95) {
              LayoutController.selectedComponent.circlePercentage = percentage;
            } else {
              LayoutController.selectedComponent.circlePercentage = DEFAULT_CIRCLE_PERCENTAGE;
            }
          } else {
            LayoutController.selectedComponent.circlePercentage = null;
          }
        }
      }
    }
    LayoutController.selectedComponent.color = window.getComputedStyle(document.getElementById('componentColorSelect').children[0]).getPropertyValue('color');
    this.undoManager.record({
      type: 'edit',
      data: { componentUuid: comp.uuid, layerUuid: layer?.uuid, previousState, childIndex }
    });
    this._positionSelectionToolbar();
    ui("#newCustomComponentDialog");
  }

  /**
   * Show the photo create/edit dialog. When editing, prefills Title and URL
   * from the currently selected photo component.
   * @param {Boolean} [editing=false] Whether the dialog should open in edit mode.
   */
  showPhotoDialog(editing = false) {
    const dialog = document.getElementById('photoComponentDialog');
    if (!dialog) return;
    const titleInput = document.getElementById('photoTitle');
    const urlInput = document.getElementById('photoUrl');
    const dialogTitleEl = document.getElementById('photoDialogTitle');
    dialog.classList.toggle('editing', editing);
    titleInput?.parentElement?.classList.remove('invalid');
    urlInput?.parentElement?.classList.remove('invalid');
    if (editing && LayoutController.selectedComponent?.baseData?.type === DataTypes.PHOTO) {
      if (titleInput) titleInput.value = LayoutController.selectedComponent.text ?? '';
      if (urlInput) urlInput.value = LayoutController.selectedComponent.url ?? '';
      if (dialogTitleEl) dialogTitleEl.textContent = 'Edit Photo';
    } else {
      if (titleInput) titleInput.value = '';
      if (urlInput) urlInput.value = '';
      if (dialogTitleEl) dialogTitleEl.textContent = 'New Photo';
    }
    ui('#photoComponentDialog');
  }

  /** Initializes event listeners for the photo dialog inputs. */
  initPhotoDialog() {
    const titleInput = document.getElementById('photoTitle');
    const urlInput = document.getElementById('photoUrl');
    const dialog = document.getElementById('photoComponentDialog');
    const submit = () => {
      if (dialog?.classList.contains('editing')) {
        this.onSavePhoto();
      } else {
        this.onCreatePhoto();
      }
    };
    [titleInput, urlInput].forEach((input) => {
      if (!input) return;
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          submit();
        }
        if (event.key === 'Escape') {
          ui('#photoComponentDialog');
        }
        event.stopPropagation();
      });
      input.addEventListener('input', (event) => {
        if (event.target.value.length > 0) {
          event.target.parentElement.classList.remove('invalid');
        }
      });
    });
  }

  /**
   * Validate the photo dialog inputs. Title must be non-empty (after trim).
   * URL must start with `https://` and parse as a valid URL.
   * @returns {?{ title: String, url: String }} The trimmed values if valid, or null.
   * @private
   */
  _validatePhotoDialogInputs() {
    const titleInput = document.getElementById('photoTitle');
    const urlInput = document.getElementById('photoUrl');
    const title = (titleInput?.value ?? '').trim();
    const url = (urlInput?.value ?? '').trim();
    let valid = true;
    if (title.length === 0) {
      titleInput?.parentElement?.classList.add('invalid');
      valid = false;
    } else {
      titleInput?.parentElement?.classList.remove('invalid');
    }
    let parsedUrl = null;
    if (url.startsWith('https://')) {
      try {
        parsedUrl = new URL(url);
      } catch (_e) {
        parsedUrl = null;
      }
    }
    if (!parsedUrl || parsedUrl.protocol !== 'https:' || !parsedUrl.hostname) {
      urlInput?.parentElement?.classList.add('invalid');
      valid = false;
    } else {
      urlInput?.parentElement?.classList.remove('invalid');
    }
    return valid ? { title, url } : null;
  }

  /**
   * Locate the layer labeled "Photos", creating it if it doesn't exist, and
   * set it as the current layer.
   * @returns {LayoutLayer}
   */
  _ensurePhotosLayer() {
    const existing = this.layers?.find((l) => l.label === 'Photos');
    if (existing) {
      this.currentLayer = existing;
      return existing;
    }
    this.newLayer();
    this.#currentLayer.label = 'Photos';
    this._applyPhotosLayerInteractivity();
    this.updateLayerList();
    return this.#currentLayer;
  }

  /**
   * Handler for the Create button in the photo dialog. Creates a new photo
   * component on the "Photos" layer (creating that layer if needed).
   */
  onCreatePhoto() {
    const validated = this._validatePhotoDialogInputs();
    if (!validated) return;
    const { title, url } = validated;
    const photoAsset = this.trackData.bundles[0].assets.find((a) => a.alias === 'photo');
    if (!photoAsset) return;
    this._ensurePhotosLayer();
    LayoutController.selectComponent(null);
    this.addComponent(photoAsset, false, { text: title, url });
    ui('#photoComponentDialog');
  }

  /**
   * Handler for the Save button in the photo dialog. Updates the selected
   * photo component's title and URL and records an undo entry.
   */
  onSavePhoto() {
    const comp = LayoutController.selectedComponent;
    if (!comp || comp.baseData?.type !== DataTypes.PHOTO || comp.locked) {
      return;
    }
    const validated = this._validatePhotoDialogInputs();
    if (!validated) return;
    const { title, url } = validated;
    const layer = comp.layer || comp.parent;
    const previousState = comp.serialize();
    const childIndex = layer ? layer.children.indexOf(comp) : -1;
    comp.text = title;
    comp.url = url;
    this.undoManager.record({
      type: 'edit',
      data: { componentUuid: comp.uuid, layerUuid: layer?.uuid, previousState, childIndex }
    });
    this._positionSelectionToolbar();
    ui('#photoComponentDialog');
  }

  /**
   * @param {Boolean} preserveReadOnly If true, preserves the current readOnly state. If false or undefined, sets readOnly to false.
   */
  reset(preserveReadOnly = false) {
    this.undoManager.suppress();
    Connection.connectionDB.clear();
    this.hideFileMenu();
    this.layers.forEach(layer => layer.destroy());
    this.layers = [];
    this.#currentLayer = null;
    this.#layoutMetadata = {};
    const layoutNameButton = document.getElementById('buttonLayoutName');
    if (layoutNameButton) layoutNameButton.textContent = "Untitled Layout";
    this.workspace.position.set(0, 0);
    this.config.clearWorkspaceSettings();
    this.workspace.scale.set(this.config.defaultZoom);
    this.checkBackgroundColorChange();
    this.drawGrid();
    this._hideSelectionToolbar();
    if (this.copiedComponent) {
      this.copiedComponent.destroy();
      this.copiedComponent = null;
    }
    LayoutController.selectedComponent = null;
    LayoutController.dragTarget = null;
    LayoutController.isPanning = false;
    LayoutController.dragWithAlt = false;
    LayoutController.panDistance = 0;
    LayoutController.previousPinchDistance = -1;
    LayoutController.browserMobileClick = false;
    if (LayoutController.ghostElement) {
        LayoutController.ghostElement.remove();
        LayoutController.ghostElement = null;
    }
    LayoutController.browserDragButton = null;
    LayoutController.browserDragTrack = null;
    LayoutController.browserDragDistance = 0;
    LayoutController.browserDragStartPos = null;
    LayoutController.boundBrowserDragMove = null;
    LayoutController.boundBrowserDragEnd = null;
    LayoutController.eventCache.clear();
    if (!preserveReadOnly) {
      this.readOnly = false;
    }
    this.newLayer();
    this.undoManager.unsuppress();
    this.undoManager.clear();
    this.updateCloudMenuVisibility();
  }

  get currentLayer() {
    return this.#currentLayer;
  }

  set currentLayer(layer) {
    if (this.#currentLayer) {
      this.#currentLayer.eventMode = 'none';
      this.#currentLayer.interactiveChildren = false;
    }
    this.#currentLayer = layer;
    if (this.#currentLayer && this.readOnly === false) {
      this.#currentLayer.eventMode = 'passive';
      this.#currentLayer.interactiveChildren = true;
    }
    this._applyPhotosLayerInteractivity();
  }

  /**
   * Force every layer named "Photos" to be interactive even when it is not
   * the current layer and even in read-only mode. Photo components need to be
   * clickable for the read-only details balloon to work.
   */
  _applyPhotosLayerInteractivity() {
    if (!this.layers) return;
    this.layers.forEach((layer) => {
      if (layer?.label === 'Photos') {
        layer.eventMode = 'passive';
        layer.interactiveChildren = true;
      }
    });
  }

  /**
   * Gets the current layout metadata.
   * @returns {LayoutMetadata} The current layout metadata
   */
  get layoutMetadata() {
    return { ...this.#layoutMetadata };
  }

  /**
   * Find a component or group across all layers by UUID.
   * @param {String} uuid
   * @returns {?Component|ComponentGroup}
   */
  findComponentByUuid(uuid) {
    for (const layer of this.layers) {
      const comp = layer.findComponentByUuid(uuid);
      if (comp) return comp;
    }
    return null;
  }

  /**
   * Find a layer by UUID.
   * @param {String} uuid
   * @returns {?LayoutLayer}
   */
  findLayerByUuid(uuid) {
    return this.layers.find(layer => layer.uuid === uuid) ?? null;
  }

  /**
   * Gets the layout name from metadata.
   * @returns {String|null} The layout name or null if not set
   */
  getLayoutName() {
    return this.#layoutMetadata.name || null;
  }

  /**
   * Sets the layout name in metadata.
   * @param {String} name The layout name (letters, numbers, hyphens, and spaces only)
   * @returns {Boolean} True if name was set, false if invalid
   */
  setLayoutName(name) {
    if (!isValidLayoutName(name)) {
      return false;
    }

    this.#layoutMetadata.name = name.trim();
    const button = document.getElementById('buttonLayoutName');
    if (button) button.textContent = this.#layoutMetadata.name || "Untitled Layout";
    return true;
  }

  /**
   * Updates cloud-related metadata after a cloud save operation.
   * @param {LayoutMetadata} cloudInfo Cloud storage information
   * @param {String} cloudInfo.cloudId The cloud layout ID
   * @param {String} [cloudInfo.s3Key] The S3 object key
   * @param {String} [cloudInfo.lastSaved] ISO 8601 timestamp of last save
   * @param {Number} [cloudInfo.version] The version number in cloud storage
   */
  updateCloudMetadata(cloudInfo) {
    if (cloudInfo.cloudId) {
      this.#layoutMetadata.cloudId = cloudInfo.cloudId;
    }
    if (cloudInfo.s3Key) {
      this.#layoutMetadata.s3Key = cloudInfo.s3Key;
    }
    if (cloudInfo.lastSaved) {
      this.#layoutMetadata.lastSaved = cloudInfo.lastSaved;
    }
    if (cloudInfo.version !== undefined) {
      this.#layoutMetadata.version = cloudInfo.version;
    }
    if (cloudInfo.isPublic !== undefined) {
      this.#layoutMetadata.isPublic = cloudInfo.isPublic;
    }
    if (cloudInfo.shareCode !== undefined) {
      this.#layoutMetadata.shareCode = cloudInfo.shareCode;
    }
    this.#layoutMetadata.source = 'cloud';
    this.updateCloudMenuVisibility();
  }

  /**
   * Clears cloud-related metadata (e.g., when creating a new layout).
   */
  clearCloudMetadata() {
    delete this.#layoutMetadata.cloudId;
    delete this.#layoutMetadata.s3Key;
    delete this.#layoutMetadata.lastSaved;
    delete this.#layoutMetadata.version;
    delete this.#layoutMetadata.isPublic;
    delete this.#layoutMetadata.shareCode;
    this.#layoutMetadata.source = 'local';
  }

  /**
   * Checks if the current layout was loaded from cloud storage.
   * @returns {Boolean} True if layout is from cloud storage
   */
  isCloudLayout() {
    return this.#layoutMetadata.source === 'cloud' && !!this.#layoutMetadata.cloudId;
  }

  /**
   * Exit read-only mode and restore interactive functionality.
   * This undoes the UI changes made when entering read-only mode in init().
   */
  async exitReadOnlyMode() {
    this.readOnly = false;

    const buttonRemove = document.getElementById('buttonRemove');
    if (buttonRemove) buttonRemove.disabled = false;

    const buttonRotate = document.getElementById('buttonRotate');
    if (buttonRotate) buttonRotate.disabled = false;

    const buttonLayoutName = document.getElementById('buttonLayoutName');
    if (buttonLayoutName) buttonLayoutName.disabled = false;

    document.getElementById('layerAdd')?.parentElement?.classList.remove('hidden');
    document.getElementById('mobileLayerAdd')?.classList.remove('hidden');
    document.getElementById('layerList')?.classList.remove('readonly');
    document.getElementById('mobileLayerList')?.classList.remove('readonly');
    if (this.#currentLayer) {
      this.#currentLayer.eventMode = 'passive';
      this.#currentLayer.interactiveChildren = true;
    }

    const allAliases = this.trackData.bundles[0].assets.map(t => t.alias);
    const unloaded = allAliases.filter(a => !Assets.cache.has(a));
    if (unloaded.length > 0) {
      await Assets.load(unloaded);
    }

    await Promise.all(this.trackData.bundles[0].assets.map(async (track) => {
      if (!track.image) {
        track.image = await this.extractTrackImage(track);
      }
    }));

    document.getElementById('componentMenu')?.classList.remove('hidden');
    this.createComponentBrowser();

    this.updateCloudMenuVisibility();
  }

  /**
   * Handle the "New Layout" button click.
   * Shows confirmation dialog if not in read-only mode.
   * If in read-only mode, resets layout and updates URL.
   */
  async onNewLayoutClick() {
    if (this.editorMode) {
      // Starting over here would throw away both the component being edited
      // and the layout set aside while the editor is open.
      this.hideFileMenu();
      await this._showEditorModeDialog('You must exit the Editor to start a new layout.');
      return;
    }
    if (this.readOnly) {
      this.reset();
      await this.exitReadOnlyMode();
      window.history.pushState({}, '', window.location.origin);
    } else {
      ui("#newLayoutConfirmDialog");
    }
    this.hideFileMenu();
  }

  /**
   * Handle the confirmation of creating a new layout.
   * Called when user confirms they want to create a new layout.
   * @see {@link LayoutController.onNewLayoutClick}
   */
  async onConfirmNewLayout() {
    ui("#newLayoutConfirmDialog");
    const wasReadOnly = this.readOnly;
    this.reset();
    if (wasReadOnly) {
      await this.exitReadOnlyMode();
      window.history.pushState({}, '', window.location.origin);
    }
  }

  /**
   * Download the current layout as a JSON file.
   * Uses the layout name for the filename if available.
   */
  async downloadLayout() {
    if (this.editorMode) {
      showSnackbar('Not available in editor mode', 'error');
      return;
    }
    /** @type {SerializedLayout} */
    const layout = {
      version: CurrentFormatVersion,
      date: Date.now(),
      x: this.workspace.x,
      y: this.workspace.y,
      zoom: this.workspace.scale.x,
      layers: this.layers.map((layer) => layer.serialize()),
      config: this.config.serializeWorkspaceSettings()
    };

    // Include metadata if layout has a name (exclude cloud-specific fields from download)
    if (this.#layoutMetadata.name) {
      layout.metadata = {
        name: this.#layoutMetadata.name
      };
    }

    const mocs = new Map();
    layout.layers.forEach(layer => {
      if (layer.mocs !== void 0 && layer.mocs !== null) {
        layer.mocs.forEach(moc => mocs.set(moc, true));
        delete layer.mocs;
      }
    });
    if (mocs.size > 0) {
      layout.mocs = await this._serializeMocs(Array.from(mocs.keys()));
      // A file naming a MOC it does not carry fails validation when opened
      // anywhere that MOC is not already loaded, which loses the whole layout.
      if (layout.mocs.length < mocs.size) {
        showSnackbar(
          'A custom MOC in this layout could not be saved, so the layout was not downloaded.',
          'error'
        );
        return;
      }
    }

    const blob = new Blob([JSON.stringify(layout)], { type: 'application/json' });

    // Use layout name for filename if available, converting spaces to underscores
    let filename = 'layout.json';
    if (this.#layoutMetadata.name) {
      filename = this.#layoutMetadata.name.replace(/ /g, '_') + '.json';
    }

    saveAs(blob, filename);
    this.hideFileMenu();
  }

  /**
   * Copy the given keys off a MOC track, normalizing `onbp` from its in-memory
   * numeric form to a hex color string. Shared by layout-file serialization and
   * the cloud MOC payloads so the two cannot drift apart.
   * @param {TrackData} track The track to read from
   * @param {Array<String>} [keys] Keys to copy; defaults to the layout-file set
   * @param {*} [absentValue] Value to use for keys missing from the track. When
   *   omitted the key is left out entirely; pass `null` to explicitly clear it.
   * @returns {Object}
   * @private
   */
  _serializeMocTrack(track, keys = MOC_TRACK_KEYS, absentValue = void 0) {
    const serialized = {};
    keys.forEach((key) => {
      if (track[key] !== void 0) {
        serialized[key] = track[key];
      } else if (absentValue !== void 0) {
        serialized[key] = absentValue;
      }
    });
    // `onbp` is a number in memory; persist it as a hex color string.
    if (typeof serialized.onbp === 'number') {
      serialized.onbp = new Color(serialized.onbp).toHex();
    }
    return serialized;
  }

  /**
   * Serialize the TrackData of user-created MOCs, embedding each one's texture
   * as a base64 data URL so the layout file is self-contained.
   * @param {Array<String>} aliases Asset aliases of the MOCs to serialize
   * @returns {Promise<Array<SerializedMoc>>}
   * @private
   */
  async _serializeMocs(aliases) {
    const serializedMocs = new Array();
    for (const alias of aliases) {
      const track = this.trackData.bundles[0].assets.find((t) => t.alias === alias);
      const texture = Assets.get(alias);
      if (!track || !texture) {
        console.warn(`Custom MOC "${alias}" is not loaded; omitting it from the downloaded layout`);
        continue;
      }
      /** @type {SerializedMoc} */
      const serialized = this._serializeMocTrack(track);
      try {
        // A texture shrunk to fit the GPU is not what the MOC's scale is for, so
        // the full-size image it came from is saved instead.
        serialized.textureData = track.textureRatio
          ? await this._fullSizeTextureData(track)
          : await this.app.renderer.extract.base64({ target: texture, format: 'png' });
      } catch (error) {
        console.error(`Failed to extract texture for custom MOC "${alias}":`, error);
        continue;
      }
      serializedMocs.push(serialized);
    }
    return serializedMocs;
  }

  /**
   * Register custom MOCs embedded in a layout file so their components can be
   * deserialized. Aliases that already exist in the base data, or that belong
   * to an internal asset, are left untouched.
   * @param {Array<SerializedMoc>} mocs
   * @returns {Promise<void>}
   * @private
   */
  async _loadLayoutMocs(mocs) {
    /** @type {Array<TrackData>} */
    const assets = this.trackData.bundles[0].assets;
    let added = false;
    // The signed-in account's MOC module, which a logout or a new sign-in
    // replaces (see disableCloudFeatures).
    const account = this._cloudMocs;
    for (const moc of mocs) {
      if (!moc?.alias || typeof moc.alias !== 'string' || assets.some((t) => t.alias === moc.alias)) {
        continue;
      }
      // Any other alias the app already uses belongs to an internal asset, and
      // registering the MOC would overwrite it: one in another manifest bundle
      // (photoOutlineSvg, which is loaded lazily so may not be cached yet), a
      // texture Component generates on first use, or any other cached entry.
      // Assets.resolver is not consulted, as a deleted MOC leaves its resolver
      // entry behind (see _removeMocLocally).
      if (this.trackData.bundles.some((bundle) => bundle.assets.some((t) => t.alias === moc.alias))
        || Component.isGeneratedAlias(moc.alias) || Assets.cache.has(moc.alias)) {
        console.warn(`Custom MOC "${moc.alias}" uses a name the app reserves; it will be omitted`);
        continue;
      }
      /** @type {TrackData} */
      const newAsset = { src: '' };
      // The texture's size over the source image's, when it had to shrink.
      let textureRatio = 1;
      let texture;
      // The full-size image, kept for _serializeMocs if the texture shrank.
      let sourceImage = moc.textureData;
      if (moc.textureData !== void 0 && moc.textureData !== null) {
        try {
          ({ texture, ratio: textureRatio } = await this._textureFromDataUrl(moc.textureData));
        } catch (error) {
          console.error(`Failed to load texture for custom MOC "${moc.alias}":`, error);
          continue;
        }
      } else if (moc.src !== void 0 && moc.src !== null) {
        // Only server-supplied MOCs reach this branch (cloud/public layouts and
        // listMocs); the URL is fetched as-is, so _validateImportData keeps `src`
        // out of untrusted local layout files. It is loaded now rather than left
        // to Assets.load, which would upload it at full size: how much it shrank
        // to fit the GPU must be known before any component is built from it.
        try {
          ({
            texture, ratio: textureRatio, blob: sourceImage,
          } = await this._textureFromUrl(moc.src));
        } catch (error) {
          console.error(`Failed to load the image for custom MOC "${moc.alias}":`, error);
          continue;
        }
        newAsset.src = moc.src;
      } else {
        console.warn(`Custom MOC "${moc.alias}" has no texture data or source; it will be omitted from the layout`);
        continue;
      }
      // Another registration (a cloud listing and a layout import can overlap)
      // may have taken the alias while this image loaded; the first one keeps it.
      // A MOC with a cloud id belongs to the account that listed it, and that
      // account may have signed out while its image loaded; logging out has
      // already cleared its MOCs, so this one must not appear after it.
      if (assets.some((t) => t.alias === moc.alias) || Assets.cache.has(moc.alias)
        || (typeof moc.mocId === 'string' && this._cloudMocs !== account)) {
        texture.destroy(true);
        continue;
      }
      // Only cached once loaded: caching an undefined texture would leave the
      // alias looking loaded to Assets.cache.has() checks further down.
      Assets.cache.set(moc.alias, texture);
      MOC_TRACK_KEYS.forEach((key) => {
        if (moc[key] !== void 0) {
          newAsset[key] = moc[key];
        }
      });
      // A texture shrunk to fit the GPU is drawn larger by Component to keep its
      // size. `scale` stays the one saved with the full-size image, and so does
      // the image itself, which _serializeMocs saves instead of the texture.
      if (textureRatio !== 1) {
        newAsset.textureRatio = textureRatio;
        newAsset.sourceImage = sourceImage;
      }
      // Only MOCs coming from the cloud carry an id; it is deliberately absent
      // from MOC_TRACK_KEYS so downloaded layouts stay portable between accounts.
      // Restricted to strings so a non-string id from any path cannot be stamped
      // onto a track (local files have `mocId` stripped at the input boundary).
      if (typeof moc.mocId === 'string') {
        newAsset.mocId = moc.mocId;
      }
      if (typeof newAsset.name !== 'string' || newAsset.name.trim().length === 0) {
        console.warn(`Custom MOC "${moc.alias}" has no usable name; using its alias instead`);
        newAsset.name = moc.alias;
      }
      newAsset.mine = 1;
      try {
        this._processAssetMetadata(newAsset);
      } catch (error) {
        // Local files are validated before they get here, but the cloud's MOC
        // list is not; one malformed MOC must not stop the rest registering.
        console.error(`Custom MOC "${moc.alias}" has invalid metadata; it will be omitted:`, error);
        if (Assets.cache.has(moc.alias)) {
          Assets.cache.remove(moc.alias);
        }
        continue;
      }
      // A placeholder first: the browser can be rebuilt while the real image is
      // extracted (another registration, a category or search change), and the
      // track must be in `assets` by then so an overlapping one is refused.
      newAsset.image = this._createPlaceholderImage(newAsset);
      assets.push(newAsset);
      this._replacePlaceholderImage(newAsset, await this.extractTrackImage(newAsset));
      added = true;
    }
    if (added) {
      this.createComponentBrowser();
    }
  }

  /**
   * Gets the CloudStorageManager for the signed-in user.
   * @returns {Promise<?CloudStorageManager>} The cloud storage manager, or null
   *   if unavailable
   * @private
   */
  async _getCloudStorage() {
    const authManager = await this._getAuthManager();
    if (!authManager || !authManager.isAuthenticated) {
      return null;
    }
    return (await authManager.getCloudStorage?.()) ?? null;
  }

  /**
   * Load cloud MOC support and bind it to the signed-in user.
   *
   * Called from the two places that already know the auth state -- startup with
   * a restored session, and the post-login update -- so the import is paid for
   * while the user is watching the app come up, never in front of a click.
   * Safe to call repeatedly; concurrent callers share the one in-flight import.
   * @returns {Promise<?CloudMocSync>} Null when nobody is signed in
   */
  async enableCloudMocs() {
    if (this._cloudMocs) {
      return this._cloudMocs;
    }
    if (this._cloudMocsReady) {
      return this._cloudMocsReady;
    }
    const ready = (async () => {
      try {
        const cloudStorage = await this._getCloudStorage();
        if (!cloudStorage) {
          return null;
        }
        // Passed through so the module can tell creating a MOC (which the API
        // gates on cloud access) from listing, updating and deleting (which it
        // does not).
        const authManager = await this._getAuthManager();
        const { CloudMocSync } = await import('../cloud/cloudMocSync.js');
        return new CloudMocSync(cloudStorage, this, authManager);
      } catch (error) {
        console.error('Failed to load cloud MOC support:', error);
        return null;
      }
    })();
    this._cloudMocsReady = ready;
    const loaded = await ready;
    // The load is started fire-and-forget from the post-login update, so a
    // logout can land while it is still in flight. Holding the promise in a
    // local means the assignment below would otherwise resume and put the
    // signed-out account's module back, defeating disableCloudFeatures(): the
    // MOCs it just removed would be re-registered, deleteMoc would stop
    // offering to sign in, and the next account would inherit this handle.
    if (this._cloudMocsReady !== ready) {
      return null;
    }
    this._cloudMocs = loaded;
    // Never leave a failed or signed-out attempt cached as the in-flight
    // promise: a later sign-in would keep resolving to that same null.
    if (!loaded) {
      this._cloudMocsReady = null;
    }
    return loaded;
  }

  /**
   * Tear down everything tied to the account that just signed out: the cloud
   * MOCs registered in the component browser, then the cloud modules themselves.
   *
   * The two halves are one method because their order is load-bearing. Removing
   * the tracks runs through the very module the release step drops, so releasing
   * first would silently turn the removal into a no-op and leave the next person
   * to sign in looking at the previous user's MOCs.
   *
   * Synchronous, and deliberately reads the already-loaded module rather than
   * awaiting enableCloudMocs(): by the time anyone can log out, signing in has
   * long since loaded it.
   * @returns {Number} The number of MOC tracks removed from the browser
   */
  disableCloudFeatures() {
    const removed = this._cloudMocs?.removeCloudMocs() ?? 0;
    this._cloudMocs = null;
    this._cloudMocsReady = null;
    this._cloudMocsLoading = null;
    this._cloudLayout = null;
    this._cloudLayoutReady = null;
    return removed;
  }

  /**
   * Load the cloud layout save and share policy for the signed-in user.
   *
   * Reached from updateCloudMenuVisibility(), which already runs at startup and
   * after every login, so the import lands with the rest of the sign-in work
   * rather than in front of the Save to Cloud button.
   *
   * Unlike enableCloudMocs() this requires cloud access, because the layout
   * endpoints do; the MOC endpoints mostly do not.
   * @returns {Promise<?CloudLayoutSave>} Null without a signed-in, cloud-enabled user
   */
  async enableCloudLayout() {
    if (this._cloudLayout) {
      return this._cloudLayout;
    }
    if (this._cloudLayoutReady) {
      return this._cloudLayoutReady;
    }
    const ready = (async () => {
      try {
        const authManager = await this._getAuthManager();
        if (!authManager || !authManager.isAuthenticated || !authManager.hasCloudAccess) {
          return null;
        }
        const { CloudLayoutSave } = await import('../cloud/cloudLayoutSave.js');
        return new CloudLayoutSave(authManager, this);
      } catch (error) {
        console.error('Failed to load cloud layout support:', error);
        return null;
      }
    })();
    this._cloudLayoutReady = ready;
    const loaded = await ready;
    // Same supersede check as enableCloudMocs: a logout during the load must
    // not be undone by this assignment resuming afterwards.
    if (this._cloudLayoutReady !== ready) {
      return null;
    }
    this._cloudLayout = loaded;
    if (!loaded) {
      this._cloudLayoutReady = null;
    }
    return loaded;
  }

  /**
   * Persist a custom MOC to cloud storage. A no-op for a signed-out user, who
   * has nowhere to save it to.
   *
   * The enableCloudMocs() call is normally already resolved -- sign-in loaded
   * it -- and is here so that a MOC committed in a session where that wiring
   * did not run still saves, rather than silently doing nothing.
   * @param {String} alias The alias of the MOC base data to save
   * @returns {Promise<?String>} The new alias if it was re-keyed, otherwise null
   * @throws {CloudStorageError} Only with code `MOC_LIMIT_REACHED`, after the
   *   failure has already been reported to the user
   */
  async saveMocToCloud(alias) {
    return (await this.enableCloudMocs())?.saveMoc(alias) ?? null;
  }

  /**
   * Map MOC asset aliases to the cloud MOC ids the layout endpoints expect.
   * @param {Array<String>} aliases
   * @returns {Array<String>} The cloud ids of the MOCs that have been synced
   * @private
   */
  _mocIdsForAliases(aliases) {
    return this._cloudMocs?.mocIdsForAliases(aliases) ?? [];
  }

  /**
   * Ensure every custom MOC placed in the layout exists in the cloud before the
   * layout itself is saved.
   * @param {Object} [options]
   * @param {Boolean} [options.upsell=true] False reports the account's MOC limit
   *   with a snackbar instead of the dialog that offers to subscribe
   * @returns {Promise<MocUploadResult>} `ok` is true when every referenced MOC is in the
   *   cloud; `reason` and `limit` say why not. Signed out, this reports
   *   'uploadFailed': the caller is about to save a cloud layout, which it
   *   cannot do either.
   * @see MocUploadResult
   * @private
   */
  async _ensureMocsInCloud(options) {
    const cloudMocs = await this.enableCloudMocs();
    return cloudMocs
      ? cloudMocs.ensureMocsInCloud(options)
      : { ok: false, reason: 'uploadFailed', limit: null };
  }

  /**
   * Load the current user's cloud MOCs and add them to the component browser.
   * Intended to run asynchronously during startup so it does not block loading.
   * @returns {Promise<void>}
   */
  async loadCloudMocs() {
    const load = (async () => (await this.enableCloudMocs())?.listAndRegister())();
    // A failed listing is a finished one: layouts waiting on it strip the MOCs
    // they cannot resolve instead of hanging.
    const finished = load.then(() => {}, () => {});
    this._cloudMocsLoading = finished;
    finished.then(() => {
      if (this._cloudMocsLoading === finished) {
        this._cloudMocsLoading = null;
      }
    });
    await load;
  }

  /**
   * Holds a layout load back until the MOCs it names are registered or the
   * user's cloud MOCs have finished loading, but only when the layout names a
   * MOC that is not registered yet and the cloud MOCs are still loading.
   * Covers the page meanwhile.
   * @param {SerializedLayout} data The layout about to be loaded
   * @returns {Promise<void>} Resolves once the load may go ahead
   * @throws {Error} With `code` CLOUD_MOCS_TIMEOUT when the MOCs are still not
   *   loaded after CLOUD_MOCS_WAIT_MS; the layout must then not be loaded
   */
  async awaitCloudMocsFor(data) {
    const loading = this._cloudMocsLoading;
    if (!loading || this._unresolvedAliases(data).length === 0) {
      return;
    }
    // exitEditorMode already has the cover up, and must keep it.
    const cover = document.getElementById('editorLoading');
    const hideLoading = cover?.classList.contains('hidden') === false
      ? () => {}
      : LayoutController.#showEditorLoading('Loading your layout...');
    let timer;
    let poll;
    try {
      const timedOut = new Promise((resolve) => {
        timer = setTimeout(() => resolve(true), LayoutController.CLOUD_MOCS_WAIT_MS);
      });
      // The listing registers MOCs one by one as their images arrive, so the
      // layout goes ahead once its own are in, not after the whole account's.
      // shortcut: polls rather than listening for registrations; fine for one
      // wait at a time, which is all a layout load makes.
      const registered = new Promise((resolve) => {
        poll = setInterval(() => {
          if (this._unresolvedAliases(data).length === 0) {
            resolve(false);
          }
        }, LayoutController.CLOUD_MOCS_POLL_MS);
      });
      if (await Promise.race([loading.then(() => false), registered, timedOut])) {
        const error = new Error(
          'Your custom MOCs could not be loaded, so the layout was not opened. '
          + 'Check your connection and try again.',
        );
        error.code = LayoutController.CLOUD_MOCS_TIMEOUT;
        throw error;
      }
    } finally {
      clearTimeout(timer);
      clearInterval(poll);
      hideLoading();
    }
  }

  /**
   * Find every component in the open layout built from the given base data alias.
   * @param {String} alias
   * @returns {Array<Component>}
   * @private
   */
  _findComponentUsage(alias) {
    const found = [];
    this.layers.forEach((layer) => {
      layer.children.forEach((child) => {
        if (child instanceof Component && child.baseData?.alias === alias) {
          found.push(child);
        }
      });
    });
    return found;
  }

  /**
   * Delete a MOC from the component browser and, when it is a cloud MOC, from
   * the user's account. Every failure is reported to the user here, so callers
   * do not need to handle the returned promise.
   * @param {String} alias The alias of the MOC base data to delete
   * @returns {Promise<void>}
   */
  async deleteMoc(alias) {
    if (this.readOnly) {
      return;
    }

    // Before anything else, including the base data lookup. Entering the editor
    // preserves the real layout to sessionStorage and resets the workspace, so
    // `this.layers` is empty and the usage check below would wrongly report the
    // MOC as unused. The preserved payload names its MOCs by alias and carries
    // no texture, so deleting one would make exitEditorMode's restore throw.
    if (this.editorMode) {
      await this._showMocEditorModeDialog();
      return;
    }

    const assets = this.trackData.bundles[0].assets;
    let baseData = /** @type {TrackData} */ (assets.find((t) => t.alias === alias));
    if (!baseData || !baseData.mine) {
      return;
    }

    if (this._findComponentUsage(alias).length > 0) {
      await this._showMocInUseDialog(baseData);
      return;
    }

    if (!(await this._confirmDeleteMoc(baseData))) {
      return;
    }

    // The confirm dialog awaits, so the layout may have changed under it.
    baseData = assets.find((t) => t.alias === alias);
    if (!baseData || !baseData.mine) {
      return;
    }
    if (this._findComponentUsage(alias).length > 0) {
      await this._showMocInUseDialog(baseData);
      return;
    }

    const name = baseData.name;

    // A MOC with no cloud id only exists in this browser -- it came from a
    // downloaded layout file -- so a signed-out user deletes it without any of
    // the cloud machinery being loaded or consulted.
    if (baseData.mocId) {
      const cloudMocs = await this.enableCloudMocs();
      if (!cloudMocs) {
        // Removing it locally would orphan the cloud record with no way back to it.
        showSnackbar('Sign in to delete a MOC from your account.', 'error');
        return;
      }
      // 'blocked' and 'failed' have both already been explained to the user.
      if ((await cloudMocs.deleteRemote(baseData)) !== 'deleted') {
        return;
      }
      // The user may have placed it while the request was in flight. Removing
      // it now would drop those pieces from the saved layout, so it stays, as a
      // MOC that only exists in this layout.
      if (this._findComponentUsage(alias).length > 0) {
        delete baseData.mocId;
        showSnackbar(
          `"${name}" was deleted from your account but kept in this layout as a local MOC.`,
          'info',
        );
        return;
      }
    }

    this._removeMocLocally(alias);
    showSnackbar(`Deleted "${name}".`, 'success');
  }

  /**
   * Open the Editor on an existing MOC so its name, category and other settings
   * can be changed. The image and size are fixed, so unlike creating a MOC there
   * is no file picker and no size prompt. Every failure is reported to the user
   * here, so callers do not need to handle the returned promise.
   * @param {String} alias The alias of the MOC base data to edit
   * @returns {Promise<void>}
   */
  async editMoc(alias) {
    if (this.readOnly) {
      return;
    }

    // Entering the editor again would preserve the editor's own workspace over
    // the user's real layout.
    if (this.editorMode) {
      await this._showMocEditorModeDialog('edit');
      return;
    }

    const assets = this.trackData.bundles[0].assets;
    if (!assets.find((t) => t.alias === alias)?.mine) {
      return;
    }

    let texture;
    try {
      // Cloud MOCs may still be loading in the background. MOCs that came from a
      // layout file are only in the cache, with nothing for Assets.load to resolve.
      texture = Assets.cache.has(alias) ? Assets.get(alias) : await Assets.load(alias);
    } catch (error) {
      console.error(`Failed to load texture for MOC "${alias}":`, error);
    }
    if (!texture) {
      showSnackbar('Could not load MOC image', 'error');
      return;
    }

    const isAdmin = await this._isAdminUser();

    // The awaits above may have let the MOC be deleted, or another editor open.
    const baseData = assets.find((t) => t.alias === alias);
    if (!baseData?.mine || this.editorMode) {
      return;
    }

    const editor = await this._enterEditorMode(isAdmin);
    editor?.showExisting(baseData, texture);
  }

  /**
   * Create a MOC from the selected ComponentGroup: render just its components to
   * an image and open the Editor on it. The size is that of the group, so unlike
   * creating a MOC from an uploaded image there is no size prompt.
   * @returns {Promise<void>}
   */
  async createMocFromSelection() {
    if (this.readOnly) {
      return;
    }
    if (this.editorMode) {
      await this._showMocEditorModeDialog('create');
      return;
    }
    const group = LayoutController.selectedComponent;
    if (!(group instanceof ComponentGroup)) {
      return;
    }
    // Read the components first: deselecting destroys a temporary group.
    const components = group.getAllComponents();
    LayoutController.selectComponent(null);

    const isAdmin = await this._isAdminUser();

    // The awaits may have let the components be deleted, or another editor open.
    if (this.editorMode || components.length === 0 || components.some((c) => c.destroyed)) {
      return;
    }

    // Render before entering the editor, which clears the workspace.
    const rendered = await this._renderComponentsToTexture(components);
    if (!rendered) {
      showSnackbar('Could not create MOC image', 'error');
      return;
    }
    if (this.editorMode) {
      rendered.texture.destroy(true);
      return;
    }

    const editor = await this._openNewMocEditor(rendered.texture, isAdmin);
    if (!editor) {
      rendered.texture.destroy(true);
      return;
    }
    editor.showRendered(rendered.texture, rendered.width, rendered.height);
  }

  /**
   * Render the given components, and nothing else on their layer, to a texture
   * at 1 pixel per world unit (16 per stud), scaled down only if needed to fit
   * the GPU's maximum texture size. Open connection markers, the layer's opacity
   * and the workspace's zoom and pan are left out.
   * @param {Array<Component>} components Components that all share one layer
   * @returns {Promise<?{texture: Texture, width: Number, height: Number}>} The
   *   texture, and its size in world units; null if it could not be rendered
   * @private
   */
  async _renderComponentsToTexture(components) {
    const { MAX_DECODED_PIXELS } = await import('../utils/imageValidation.js');
    const layer = components[0]?.parent;
    if (!layer || components.some((c) => c.destroyed || c.parent !== layer)) {
      return null;
    }

    const members = new Set(components);
    /** @type {Array<[Container, Boolean]>} */
    const hidden = [];
    const hide = (target) => {
      if (target) {
        hidden.push([target, target.visible]);
        target.visible = false;
      }
    };
    const layerState = { alpha: layer.alpha, visible: layer.visible };
    let canvas;
    let width;
    let height;
    try {
      // This includes the layer's overlay, which draws the connection markers.
      layer.children.forEach((child) => {
        if (!members.has(child)) {
          hide(child);
        }
      });
      components.forEach((component) => {
        component.connections?.forEach((connection) => hide(connection.circle));
      });
      layer.alpha = 1;
      layer.visible = true;

      const bounds = layer.getLocalBounds();
      const x = Math.floor(bounds.minX);
      const y = Math.floor(bounds.minY);
      width = Math.ceil(bounds.maxX) - x;
      height = Math.ceil(bounds.maxY) - y;
      if (!(width >= 1 && height >= 1)) {
        return null;
      }

      const maxTextureSize = this._maxTextureSize();
      const resolution = Math.min(
        1,
        maxTextureSize / Math.max(width, height),
        Math.sqrt(MAX_DECODED_PIXELS / (width * height))
      );
      canvas = this.app.renderer.extract.canvas({
        target: layer,
        frame: new Rectangle(x, y, width, height),
        resolution,
        antialias: true
      });
    } catch (error) {
      console.error('Failed to render components for MOC:', error);
      return null;
    } finally {
      hidden.reverse().forEach(([target, visible]) => {
        target.visible = visible;
      });
      layer.alpha = layerState.alpha;
      layer.visible = layerState.visible;
    }

    // The texture is built the same way as one from an uploaded image. PixiJS
    // cannot extract a canvas-backed texture again, which saving the MOC does,
    // and a scaled-down RenderTexture is not as wide as its real pixels, which
    // the MOC's scale is worked out from.
    let bitmap;
    try {
      bitmap = await createImageBitmap(canvas);
    } catch (error) {
      console.error('Failed to render components for MOC:', error);
      return null;
    }
    return { texture: Texture.from(bitmap), width, height };
  }

  /**
   * Remove a MOC's base data, texture and any lingering references to it from the
   * running app. The cloud side, if any, has already been dealt with.
   * @param {String} alias
   * @private
   */
  _removeMocLocally(alias) {
    const assets = this.trackData.bundles[0].assets;
    const index = assets.findIndex((t) => t.alias === alias);
    if (index >= 0) {
      assets.splice(index, 1);
    }
    // Only the cache entry is dropped, not Assets.unload(): an in-flight
    // background load or an already-extracted browser image may still hold the
    // texture. Assets.add also leaves a resolver entry with no public removal
    // API, which is harmless because the alias is derived from the mocId.
    if (Assets.cache.has(alias)) {
      Assets.cache.remove(alias);
    }

    if (this.copiedComponent) {
      const members = this.copiedComponent instanceof ComponentGroup
        ? this.copiedComponent.getAllComponents() : [this.copiedComponent];
      if (members.some((member) => member.baseData?.alias === alias)) {
        if (this.copiedComponent instanceof ComponentGroup && this.copiedComponent.isTemporary) {
          this.copiedComponent.isTemporary = false;
        }
        this.copiedComponent.destroy();
        this.copiedComponent = null;
      }
    }

    this.undoManager?.clearIfReferencesAlias(alias);
    this.createComponentBrowser();
  }

  /**
   * Ask the user to confirm deleting a MOC.
   * @param {TrackData} baseData
   * @returns {Promise<Boolean>} True if the user confirmed
   * @private
   */
  _confirmDeleteMoc(baseData) {
    return new Promise((resolve) => {
      document.getElementById('deleteMocDialog')?.remove();
      const dialog = document.createElement('dialog');
      dialog.className = 'no-padding border large-width surface-container-high small-round';
      dialog.id = 'deleteMocDialog';
      dialog.innerHTML = `
        <div>
          <header class="fill top-round small-round small-padding right-padding"
            style="min-block-size: 3.2rem;">
            <nav>
              <h6 class="max">Delete MOC?</h6>
              <button class="circle medium transparent" data-ui="#deleteMocDialog">
                <i class="medium bold">close</i>
              </button>
            </nav>
          </header>
          <div class="small-padding horizontal-padding extra-text">
            <p id="deleteMocMessage"></p>
          </div>
          <hr>
          <nav class="no-padding no-space no-margin">
            <button class="no-round max extra-text left-button primary-text"
              id="deleteMocConfirm"><span>Yes, Delete</span></button>
            <button class="no-round max extra-text right-button error"
              id="deleteMocCancel"><span>Cancel</span></button>
          </nav>
        </div>
      `;
      // MOC names come from the server or a local layout file, so textContent.
      dialog.querySelector('#deleteMocMessage').textContent = baseData.mocId
        ? `Delete "${baseData.name}"? It will be removed from your account `
          + 'and from this browser.'
        : `Delete "${baseData.name}"? It only exists in this browser and `
          + 'cannot be recovered.';
      document.body.appendChild(dialog);

      let outcome = false;
      dialog.addEventListener('close', () => {
        dialog.remove();
        resolve(outcome);
      });
      const closeDialog = () => ui('#deleteMocDialog');
      dialog.querySelector('#deleteMocConfirm').addEventListener('click', () => {
        outcome = true;
        closeDialog();
      });
      dialog.querySelector('#deleteMocCancel').addEventListener('click', () => {
        outcome = false;
        closeDialog();
      });

      ui('#deleteMocDialog');
    });
  }

  /**
   * Build and show a dismiss-only dialog explaining why a MOC was not deleted.
   * @param {String} id The dialog element id
   * @param {String} title The header text
   * @param {function(HTMLElement): void} buildBody Fills the body element
   * @returns {Promise<void>} Resolves when the dialog closes
   * @private
   */
  _showMocNoticeDialog(id, title, buildBody) {
    return new Promise((resolve) => {
      document.getElementById(id)?.remove();
      const dialog = document.createElement('dialog');
      dialog.className = 'no-padding border large-width surface-container-high small-round';
      dialog.id = id;
      dialog.innerHTML = `
        <div>
          <header class="fill top-round small-round small-padding right-padding"
            style="min-block-size: 3.2rem;">
            <nav>
              <h6 class="max" id="${id}Title"></h6>
              <button class="circle medium transparent" data-ui="#${id}">
                <i class="medium bold">close</i>
              </button>
            </nav>
          </header>
          <div class="small-padding horizontal-padding extra-text" id="${id}Body"></div>
          <hr>
          <nav class="no-padding no-space no-margin">
            <button class="no-round max extra-text primary-text"
              id="${id}Ok"><span>OK</span></button>
          </nav>
        </div>
      `;
      dialog.querySelector(`#${id}Title`).textContent = title;
      buildBody(dialog.querySelector(`#${id}Body`));
      document.body.appendChild(dialog);

      dialog.addEventListener('close', () => {
        dialog.remove();
        resolve();
      });
      dialog.querySelector(`#${id}Ok`).addEventListener('click', () => ui(`#${id}`));

      ui(`#${id}`);
    });
  }

  /**
   * Tell the user that MOCs cannot be deleted or edited while the editor is open.
   * @param {String} [action='delete'] The verb for what the user tried to do
   * @returns {Promise<void>}
   * @private
   */
  _showMocEditorModeDialog(action = 'delete') {
    return this._showEditorModeDialog(`You must exit the Editor to ${action} MOCs.`);
  }

  /**
   * Refuses an action that cannot run while the editor is open.
   * @param {String} text The explanation to show when the editor is open
   * @returns {Promise<Boolean>} True when the editor is open and the user was told
   */
  async refuseInEditorMode(text) {
    if (!this.editorMode) {
      return false;
    }
    await this._showEditorModeDialog(text);
    return true;
  }

  /**
   * Tell the user that what they tried cannot be done while the editor is open.
   * @param {String} text The explanation to show
   * @returns {Promise<void>}
   * @private
   */
  _showEditorModeDialog(text) {
    return this._showMocNoticeDialog('mocEditorModeDialog', 'Exit the Editor', (body) => {
      const message = document.createElement('p');
      message.textContent = text;
      body.appendChild(message);
    });
  }

  /**
   * Tell the user the MOC is still placed in the layout they have open.
   * @param {TrackData} baseData
   * @returns {Promise<void>}
   * @private
   */
  _showMocInUseDialog(baseData) {
    return this._showMocNoticeDialog('mocInUseDialog', 'MOC In Use', (body) => {
      const message = document.createElement('p');
      message.textContent = `The layout you have open is using "${baseData.name}". `
        + 'Close the layout before deleting the MOC.';
      body.appendChild(message);
    });
  }

  /**
   * The largest texture width or height the GPU supports. `gl.MAX_TEXTURE_SIZE`
   * on its own is only the enum used to ask for it.
   * @returns {Number} The limit in pixels, or 4096 when it cannot be queried
   * @private
   */
  _maxTextureSize() {
    const gl = this.app.renderer.gl;
    const size = gl?.getParameter?.(gl.MAX_TEXTURE_SIZE);
    return Number.isFinite(size) && size > 0 ? size : 4096;
  }

  /**
   * Shrink a decoded image, keeping its shape, to fit the largest texture the
   * GPU supports. A texture over that limit fails to upload and draws as
   * nothing, and the decode limit alone lets through images such as an
   * 8064x6048 phone photo.
   * @param {ImageBitmap} bitmap Closed when a smaller copy replaces it
   * @returns {Promise<{bitmap: ImageBitmap, ratio: Number}>} The image to use,
   *   and its longer side over the original's: 1 when it already fits
   * @private
   */
  async _fitBitmapToGpu(bitmap) {
    const max = this._maxTextureSize();
    if (bitmap.width <= max && bitmap.height <= max) {
      return { bitmap, ratio: 1 };
    }
    const fit = max / Math.max(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.min(max, Math.round(bitmap.width * fit)));
    canvas.height = Math.max(1, Math.min(max, Math.round(bitmap.height * fit)));
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    // From the longer side: the shorter one is rounded, down to 1 pixel for a
    // thin image, so its ratio can be far off.
    const ratio = Math.max(canvas.width, canvas.height) / Math.max(bitmap.width, bitmap.height);
    // An ImageBitmap rather than the canvas: PixiJS cannot extract a
    // canvas-backed texture, which saving the MOC does.
    const scaled = await createImageBitmap(canvas);
    bitmap.close?.();
    return { bitmap: scaled, ratio };
  }

  /**
   * Decode an embedded MOC texture data URL into a Texture, shrunk to fit the
   * GPU if need be.
   * @param {String} dataUrl
   * @returns {Promise<{texture: Texture, ratio: Number}>} The texture, and its
   *   longer side over the embedded image's, by which the MOC's scale is
   *   divided to keep its size on the layout
   * @throws {Error} If the data URL is malformed or the image cannot be decoded
   * @private
   */
  async _textureFromDataUrl(dataUrl) {
    if (typeof dataUrl !== 'string' || !MOC_TEXTURE_DATA_URL.test(dataUrl)) {
      throw new Error('Unsupported or malformed texture data');
    }
    const blob = await (await fetch(dataUrl)).blob();
    const buffer = await blob.arrayBuffer();
    const {
      checkMagicBytes, readImageDimensions, MAX_DECODED_PIXELS,
    } = await import('../utils/imageValidation.js');
    const magic = checkMagicBytes(buffer);
    if (!magic.ok || magic.mime !== blob.type) {
      throw new Error('Texture data is not a valid image');
    }
    // Refused from the header, before decoding: a small file can claim a size
    // that would exhaust memory once decoded. The check after decoding stays
    // as a backstop.
    const dims = readImageDimensions(buffer, magic.mime);
    if (!dims) {
      throw new Error('Texture data is not a valid image');
    }
    if (dims.width * dims.height > MAX_DECODED_PIXELS) {
      throw new Error('Texture is too large');
    }
    const decoded = await createImageBitmap(blob);
    if (decoded.width * decoded.height > MAX_DECODED_PIXELS) {
      decoded.close?.();
      throw new Error('Texture is too large');
    }
    const { bitmap, ratio } = await this._fitBitmapToGpu(decoded);
    // skipCache: the caller caches it under the MOC's alias, and dropping that
    // entry alone must let it go.
    return { texture: Texture.from(bitmap, true), ratio };
  }

  /**
   * Fetch a server-supplied MOC image into a Texture, shrunk to fit the GPU if
   * need be, as _textureFromDataUrl does for an embedded one.
   * @param {String} url
   * @returns {Promise<{texture: Texture, ratio: Number, blob: Blob}>} The
   *   texture, its longer side over the image's, and the fetched image
   * @throws {Error} If the image cannot be fetched or decoded
   * @private
   */
  async _textureFromUrl(url) {
    // A CORS fetch, as Assets.load makes for an image URL; WebGL refuses a
    // cross-origin image without CORS anyway.
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`Failed to fetch image: ${response.status}`);
    }
    const blob = await response.blob();
    const decoded = await createImageBitmap(blob);
    const { bitmap, ratio } = await this._fitBitmapToGpu(decoded);
    // skipCache, as in _textureFromDataUrl.
    return { texture: Texture.from(bitmap, true), ratio, blob };
  }

  /**
   * The full-size image of a MOC whose texture was shrunk to fit the GPU, as a
   * data URL: the embedded data it was loaded from, or the image first fetched
   * from its `src`. Not fetched again: a presigned `src` expires.
   * shortcut: keeps each shrunk MOC's full-size image in memory for the
   * session; drop it if memory on small devices becomes a problem.
   * @param {TrackData} track
   * @returns {Promise<String>}
   * @throws {Error} If the image is not a supported type
   * @private
   */
  async _fullSizeTextureData(track) {
    if (typeof track.sourceImage === 'string') {
      return track.sourceImage;
    }
    // Typed from its bytes, as the host's Content-Type may be missing.
    const { checkMagicBytes } = await import('../utils/imageValidation.js');
    const magic = checkMagicBytes(await track.sourceImage.arrayBuffer());
    if (!magic.ok) {
      throw new Error('Unsupported image type');
    }
    const blob = new Blob([track.sourceImage], { type: magic.mime });
    const dataUrl = await new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(blob);
    });
    if (!MOC_TEXTURE_DATA_URL.test(dataUrl)) {
      throw new Error('Unsupported image type');
    }
    return dataUrl;
  }

  /**
   * Export the current layout as an image.
   */
  async exportLayout() {
    if (this.editorMode) {
      showSnackbar('Not available in editor mode', 'error');
      return;
    }
    this.hideFileMenu();
    LayoutController.selectComponent(null);
    document.getElementById('exportloading').classList.remove('hidden');
    let preScale = this.workspace.scale.x;
    let prePos = this.workspace.position.clone();
    try {
      // This is just to make sure that the browser repaints before we move on.
      // One pixel is enough for that, and the whole stage can be too big to extract.
      await this.app.renderer.extract.base64({
        target: this.app.stage,
        frame: new Rectangle(0, 0, 1, 1),
      });
      this.workspace.scale.set(1.0);
      this.workspace.position.set(0, 0);
      const maxTextureSize = this._maxTextureSize();
      // Refuse a layout that would need to shrink below this scale to fit the GPU: a stud
      // (16 px) would be under 1/64 px, so the image would show nothing. At 4096 px this
      // still allows a layout 262,144 studs (about 2 km) across. Checked before
      // drawGrid(true), whose work grows with the layout's size, on the layout's own
      // bounds: the stage still holds the on-screen grid at this point. A NaN or
      // Infinity size fails the <= test, so it is refused too.
      const minScale = 1 / 1024;
      const tooSpreadOut = (width, height) => {
        if (Math.max(width, height) * minScale <= maxTextureSize) {
          return false;
        }
        showSnackbar('This layout is too spread out to export as an image', 'error');
        return true;
      };
      const layoutBounds = this.workspace.getLocalBounds();
      if (tooSpreadOut(layoutBounds.width, layoutBounds.height)) {
        return;
      }
      this.drawGrid(true);
      // Adjust scale so we don't exceed the GPU's maximum texture size
      const stageWidth = this.app.stage.width;
      const stageHeight = this.app.stage.height;
      // Checked again on what will be extracted: the export grid rounds the layout's
      // bounds out to whole grid cells.
      if (tooSpreadOut(stageWidth, stageHeight)) {
        return;
      }

      let rescale = 1.0;
      if (stageWidth > maxTextureSize || stageHeight > maxTextureSize) {
        // Calculate scale to fit both dimensions within max texture size while
        // maintaining aspect ratio
        const scaleX = maxTextureSize / stageWidth;
        const scaleY = maxTextureSize / stageHeight;
        rescale = Math.min(scaleX, scaleY);
      }
      this.workspace.scale.set(rescale);
      this.grid.scale.set(rescale);
      this.subGrid.scale.set(rescale);
      this.app.renderer.extract.download({
        target: this.app.stage, filename: 'layout.png', resolution: 1,
      });
    } catch (error) {
      console.error('Layout export failed', error);
      showSnackbar('Could not export the layout image', 'error');
    } finally {
      document.getElementById('exportloading').classList.add('hidden');
      this.workspace.scale.set(preScale);
      this.grid.scale.set(1.0);
      this.subGrid.scale.set(1.0);
      this.workspace.position.set(prePos.x, prePos.y);
      this.drawGrid();
    }
  }

  /**
   * Handler for the keydown event.
   * @param {KeyboardEvent} event The keydown event
   */
  onKeyDown(event) {
    // A dialog's keys belong to it: none of these shortcuts should act on the
    // layout behind it (Ctrl+Z, Delete...), and Space must still press a focused
    // button rather than being prevented for panning. Checked for any open
    // dialog, not the event's target, because clicking a dialog's text moves
    // focus to the body. The dialog's own handling, Escape included, is untouched.
    if (document.querySelector('dialog[open]')) {
      return;
    }
    this.hideFileMenu();
    this._hideMocMenu();
    if (!this.readOnly) {
      if (LayoutController.dragTarget || LayoutController.selectedComponent) {
        if (event.key.toLowerCase() === 'r' && !event.ctrlKey && !event.metaKey) {
          this.rotateSelectedComponent(event.shiftKey);
        }
      }
      if (LayoutController.selectedComponent) {
        if (event.key === 'Delete' || event.key === 'Backspace') {
          this.deleteSelectedComponent();
        }
        if (event.key === 'Escape') {
          LayoutController.selectComponent(null);
        }
        if (event.key === 'PageUp') {
          this.bringSelectedComponentToFront();
          event.preventDefault();
        }
        if (event.key === 'PageDown') {
          this.sendSelectedComponentToBack();
          event.preventDefault();
        }
        if (event.key === 'd' && (event.ctrlKey || event.metaKey)) {
          this.duplicateSelectedComponent();
          event.preventDefault();
        }
        if (event.key === 'c' && (event.ctrlKey || event.metaKey)) {
          this.copySelectedComponent();
          event.preventDefault();
        }
        if (event.key === 'L' && (event.ctrlKey || event.metaKey) && event.shiftKey) {
          if (LayoutController.selectedComponent.locked) {
            this.unlockComponent();
          } else {
            this.lockComponent();
          }
          event.preventDefault();
        }
        // Select Connected (Ctrl+Shift+A on Windows/Linux, Cmd+Shift+A on Mac)
        if (event.key === 'A' && (event.ctrlKey || event.metaKey) && event.shiftKey) {
          this.selectConnected();
          event.preventDefault();
        }
        if (event.key === 'H' && event.shiftKey && !event.ctrlKey && !event.metaKey) {
          this.flipSelectedComponent();
          event.preventDefault();
        }
      }
      // Select All (Ctrl+A on Windows/Linux, Cmd+A on Mac)
      if (event.key === 'a' && (event.ctrlKey || event.metaKey) && !event.shiftKey) {
        this.selectAll();
        event.preventDefault();
      }
      if (event.key === 'v' && (event.ctrlKey || event.metaKey)) {
        this.pasteComponent();
        event.preventDefault();
      }
      if (LayoutController.dragTarget == null && event.key === 'z' && (event.ctrlKey || event.metaKey) && !event.shiftKey) {
        this.undoManager.undo();
        event.preventDefault();
      }
    }
    if (event.key === '0' && (event.ctrlKey || event.metaKey)) {
      this.workspace.scale.set(this.config.defaultZoom);
      this.workspace.position.set(0, 0);
      this._positionSelectionToolbar();
      this.drawGrid();
    }
    if (event.key === 'ArrowUp') {
      this.workspace.position.set(this.workspace.x, this.workspace.y + 10);
      this._positionSelectionToolbar();
      this.drawGrid();
    }
    if (event.key === 'ArrowDown') {
      this.workspace.position.set(this.workspace.x, this.workspace.y - 10);
      this._positionSelectionToolbar();
      this.drawGrid();
    }
    if (event.key === 'ArrowLeft') {
      this.workspace.position.set(this.workspace.x + 10, this.workspace.y);
      this._positionSelectionToolbar();
      this.drawGrid();
    }
    if (event.key === 'ArrowRight') {
      this.workspace.position.set(this.workspace.x - 10, this.workspace.y);
      this._positionSelectionToolbar();
      this.drawGrid();
    }
    if (event.key === 'l' && (event.ctrlKey || event.metaKey) && this.readOnly === false) {
      this.newLayer();
    }
    if (event.code === 'Space' && !event.ctrlKey && !event.shiftKey && !event.altKey && !event.metaKey) {
      if (!this.isSpaceDown) {
        this.isSpaceDown = true;
        this.updateCursor();
      }
      event.preventDefault();
      return;
    }
    if (event.key === '}' && event.ctrlKey && event.shiftKey) {
      this._openImageForEditor();
    }
  }

/**
 * @param {KeyboardEvent} event The keyup event
 */
  onKeyUp(event) {
    if (event.code === 'Space') {
      this.isSpaceDown = false;
      this.updateCursor();
    }
  }

  updateCursor() {
    if (LayoutController.isPanning) {
      this.app.canvas.style.cursor = 'grabbing';
    } else if (this.isSpaceDown) {
      this.app.canvas.style.cursor = 'grab';
    } else {
      this.app.canvas.style.cursor = 'default';
    }
  }

  /**
   * Handler for the import button click event.
   * For authenticated users with cloud access, shows FileDialog.
   * For unauthenticated users, uses existing local file import.
   */
  async onImportClick() {
    if (this.editorMode) {
      // Opening a layout here would throw away both the component being edited
      // and the layout set aside while the editor is open.
      this.hideFileMenu();
      await this._showEditorModeDialog('You must exit the Editor to open a layout.');
      return;
    }
    // Check if user is authenticated with cloud access
    const authManager = await this._getAuthManager();
    if (authManager && authManager.isAuthenticated && authManager.hasCloudAccess) {
      try {
        // Dynamically import FileDialog from private cloud directory
        const cloudFeatures = authManager.getCloudFeatures();
        if (cloudFeatures && cloudFeatures.fileDialog) {
          this.hideFileMenu();
          await cloudFeatures.fileDialog.showOpenDialog();
          return;
        }
      } catch (error) {
        console.error('Failed to load cloud file dialog:', error);
        // Fall through to local file import
      }
    }

    // Default to local file import for unauthenticated users or on error
    this._openLocalFile();
  }

  /**
   * Opens a file picker for a component-source image, validates it, and hands
   * the resulting Texture to the EditorController. Safe to call repeatedly:
   * if the EditorController singleton already exists, it is reset before the
   * new upload is shown. All error paths surface a snackbar to the user.
   * @private
   */
  async _openImageForEditor() {
    if (this.editorMode) {
      // The Create MOC tile is hidden in editor mode, but the keyboard shortcut
      // still lands here. Entering again would set the editor's workspace aside
      // over the user's real layout.
      await this._showMocEditorModeDialog('create');
      return;
    }
    const isAdmin = await this._isAdminUser();

    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/jpeg,image/gif,image/webp';
    input.onchange = async () => {
      if (input.files.length !== 1) {
        showSnackbar('Please select a single image file', 'error');
        return;
      }
      const file = input.files[0];

      const {
        validateImageFile, checkMagicBytes, readImageDimensions, MAX_DECODED_PIXELS,
      } = await import('../utils/imageValidation.js');

      const validation = validateImageFile(file);
      if (!validation.ok) {
        showSnackbar(validation.reason, 'error');
        return;
      }

      let buffer;
      try {
        buffer = await file.arrayBuffer();
      } catch (err) {
        console.error('Failed to read image file:', err);
        showSnackbar('Could not read image file', 'error');
        return;
      }

      const magic = checkMagicBytes(buffer);
      if (!magic.ok || magic.mime !== file.type) {
        showSnackbar('File does not appear to be a valid image', 'error');
        return;
      }

      // Refused from the header, before decoding: a small file can claim a size
      // that would exhaust memory once decoded. The check after decoding stays
      // as a backstop.
      const dims = readImageDimensions(buffer, magic.mime);
      if (!dims) {
        showSnackbar('File does not appear to be a valid image', 'error');
        return;
      }
      if (dims.width * dims.height > MAX_DECODED_PIXELS) {
        showSnackbar('Image is too large', 'error');
        return;
      }

      const blob = new Blob([buffer], { type: magic.mime });

      // Decode the blob ourselves rather than handing a blob: URL to
      // Assets.load — PixiJS's asset loader can't infer the format from a
      // blob URL and refuses to parse it.
      let bitmap;
      try {
        bitmap = await createImageBitmap(blob);
      } catch (err) {
        console.error('Failed to decode image:', err);
        showSnackbar('Could not load image', 'error');
        return;
      }

      if (bitmap.width * bitmap.height > MAX_DECODED_PIXELS) {
        showSnackbar('Image is too large', 'error');
        bitmap.close?.();
        return;
      }

      // The size the user enters next sets the MOC's scale, so a shrunk image
      // needs nothing else adjusted.
      try {
        ({ bitmap } = await this._fitBitmapToGpu(bitmap));
      } catch (err) {
        console.error('Failed to shrink image:', err);
        showSnackbar('Could not load image', 'error');
        bitmap.close?.();
        return;
      }

      const texture = Texture.from(bitmap);
      const editor = await this._openNewMocEditor(texture, isAdmin);
      if (!editor) {
        texture.destroy(true);
        return;
      }
      editor.show(texture);
    };
    LayoutController._showFilePicker(input);
  }

  /**
   * Enter the Editor for a new MOC, caching its texture under a fresh alias. The
   * caller then shows the editor.
   * @param {Texture} texture The new MOC's image
   * @param {Boolean} isAdmin
   * @returns {Promise<?EditorController>} Null if the editor did not open, in
   *   which case the texture is the caller's to dispose of
   * @private
   */
  async _openNewMocEditor(texture, isAdmin) {
    // Strip hyphens: PixiJS's asset cache normalizes aliases in a way that
    // treats hyphens as separators, so `cache.set('foo-bar', tex)` ends up
    // keyed as `foobar`. Handing the hyphenated form back to Assets.get()
    // later returns undefined.
    const alias = 'newComponent' + crypto.randomUUID().replaceAll('-', '');
    Assets.cache.set(alias, texture);

    const editor = await this._enterEditorMode(isAdmin);
    if (!editor) {
      Assets.cache.remove(alias);
      return null;
    }
    editor.currentAlias = alias;
    editor.baseData.alias = alias;
    return editor;
  }

  /**
   * Whether the signed-in user is an admin.
   * @returns {Promise<Boolean>} False when signed out or when it cannot be determined
   * @private
   */
  async _isAdminUser() {
    return false; // Until admin functions are fixed
    const authManager = await this._getAuthManager();
    if (!authManager) {
      return false;
    }
    try {
      return await authManager.hasFeatureAccess('admin');
    } catch (err) {
      console.error('Failed to determine admin status:', err);
      return false;
    }
  }

  /**
   * Switch the workspace over to the Editor: get a freshly reset EditorController,
   * preserve the user's current layout so exitEditorMode can restore it, then
   * clear the workspace and set the `editor-mode` body class that controls which
   * toolbar buttons are hidden. The caller then shows the editor.
   *
   * Nothing is cleared unless the layout was preserved first: a failed cloud
   * save, a declined MOC upload or unavailable storage leaves the workspace as
   * it was, and the editor does not open.
   * @param {Boolean} isAdmin
   * @returns {Promise<?EditorController>} Null if the layout could not be
   *   preserved, in which case the user has been told
   * @private
   */
  async _enterEditorMode(isAdmin) {
    // Up until the editor is, so nothing is edited after the layout's snapshot.
    const hideLoading = LayoutController.#showEditorLoading('Saving your layout...');
    try {
      // Loaded first, so that nothing is left to wait for once the layout has
      // been set aside.
      const [{ LayoutPreservation, EDITOR_LAYOUT_KEY }, module] = await Promise.all([
        import('../utils/layoutPreservation.js'),
        import('./editorController.js'),
      ]);
      let preserved = false;
      try {
        preserved = await new LayoutPreservation({
          storage: sessionStorage,
          key: EDITOR_LAYOUT_KEY,
        }).save();
      } catch (error) {
        // Reading sessionStorage itself throws when storage is switched off.
        console.error('Unable to preserve the layout before opening the editor:', error);
      }
      if (!preserved) {
        showSnackbar(
          'Your layout could not be set aside, so the editor did not open. '
            + 'Save or download your layout, then try again.',
          'error'
        );
        return null;
      }

      if (LayoutController.editorController) {
        LayoutController.editorController.reset();
        LayoutController.editorController.isAdmin = isAdmin;
      } else {
        LayoutController.editorController = new module.EditorController(this, isAdmin);
      }
      this.reset();
      this.editorMode = true;
      document.body.classList.add('editor-mode');
      return LayoutController.editorController;
    } finally {
      hideLoading();
    }
  }

  /**
   * Covers the layout, saying what is happening, while the editor is entered or
   * left: a cloud layout can take a few seconds to save or load, and an edit made
   * meanwhile would be lost.
   * @param {String} text What the cover says
   * @returns {function(): void} Takes the cover down
   */
  static #showEditorLoading(text) {
    const loading = document.getElementById('editorLoading');
    const label = document.getElementById('editorLoadingText');
    if (label) label.textContent = text;
    loading?.classList.remove('hidden');
    return () => loading?.classList.add('hidden');
  }

  /**
   * Tears down editor mode: hides the editor panel, resets the
   * EditorController singleton, clears the workspace, and removes the
   * `editor-mode` body class that controls which toolbar buttons are hidden.
   * @param {Boolean} [restore=true] When true, restores the layout that was open
   *   before the editor was entered. When false, the preserved layout is discarded. Default true.
   */
  async exitEditorMode(restore = true) {
    // Up before the workspace is emptied, and until the layout is back: a
    // component placed while a cloud layout loads would be wiped by its import.
    const hideLoading = LayoutController.#showEditorLoading('Loading your layout...');
    try {
      document.getElementById('componentEditor')?.classList.add('hidden');
      LayoutController.editorController?.reset();
      document.body.classList.remove('editor-mode');
      this.editorMode = false;
      this.reset();
      const { LayoutPreservation, EDITOR_LAYOUT_KEY } = await import(
        '../utils/layoutPreservation.js'
      );
      const preservation = new LayoutPreservation({
        storage: sessionStorage,
        key: EDITOR_LAYOUT_KEY,
      });
      if (restore) {
        await preservation.restore();
      } else {
        preservation.clear();
      }
    } finally {
      hideLoading();
    }
  }

  /**
   * Opens a native file picker for a JSON layout file and imports it.
   * @private
   */
  _openLocalFile() {
    let input = document.createElement('input');
    input.type = 'file';
    input.accept = '.json,application/json';
    input.onchange = _ => {
      if (input.files.length > 1) {
        console.error("Only one file at a time");
        // TODO: Show an error, only one file at a time
        return;
      }
      const file = input.files[0];
      if (file && file.type === 'application/json') {
        const reader = new FileReader();
        reader.onload = async _ => {
          try {
            /** @type {SerializedLayout} */
            const data = JSON.parse(reader.result);
            if (data && data?.version < CurrentFormatVersion) {
              await import('../utils/layoutUpgrade.js').then((module) => {
                module.upgradeLayout(data);
              });
            }
            if (LayoutController._validateImportData(data) === false) {
              console.error("Invalid layout data");
              // TODO: Show an error message to user
              return;
            }
            // Strip any `mocId` at the untrusted-input boundary (same place `src`
            // is rejected): a hand-edited file could otherwise stamp a MOC with
            // an id the saving user does not own, which _mocIdsForAliases would
            // then submit as their own MOC. Local MOCs earn a fresh id on upload.
            data.mocs?.forEach((moc) => { delete moc.mocId; });
            if (this.readOnly) {
              this.reset();
              await this.exitReadOnlyMode();
              window.history.pushState({}, '', window.location.origin);
            }
            await this._importLayout(data);
          } catch (e) {
            console.error(e);
            if (e instanceof SyntaxError) {
              // TODO: Show an error message to user
              return;
            }
          }
        };
        reader.onerror = (e) => {
          console.error(e);
          // TODO: Show an error message to user
        };
        reader.readAsText(file);
      }
    };
    LayoutController._showFilePicker(input);
  }

  /**
   * Opens the native picker for a file input. The input is kept in the page,
   * hidden, until the picker closes: iOS 27 Safari can garbage-collect a
   * detached input while its picker is open, and then never fires `change`.
   * @param {HTMLInputElement} input
   * @private
   */
  static _showFilePicker(input) {
    document.querySelectorAll('input[data-file-picker]').forEach((old) => old.remove());
    input.hidden = true;
    input.dataset.filePicker = '';
    const remove = () => input.remove();
    input.addEventListener('change', remove, { once: true });
    input.addEventListener('cancel', remove, { once: true });
    document.body.appendChild(input);
    input.click();
  }

  /**
   * Handler for the cloud save button click event.
   * Saves the current layout to cloud storage.
   */
  async onCloudSaveClick() {
    this.hideFileMenu();

    // These two checks stay here so a signed-out or cloud-less user gets the
    // right message without any of the cloud code being fetched.
    const authManager = await this._getAuthManager();
    if (!authManager || !authManager.isAuthenticated) {
      showSnackbar('Please sign in to save layouts to the cloud.', 'error');
      return;
    }

    if (!authManager.hasCloudAccess) {
      showSnackbar('Your account does not have cloud storage access.', 'error');
      return;
    }

    // Loaded at sign-in by updateCloudMenuVisibility, so this resolves without
    // a fetch. Everything past this point is account policy.
    const cloudLayout = await this.enableCloudLayout();
    if (!cloudLayout) {
      showSnackbar('Cloud storage not available.', 'error');
      return;
    }

    await cloudLayout.onCloudSaveClick();
  }

  /**
   * Shows the layout naming dialog for unnamed layouts.
   * @private
   */
  _showLayoutNameDialog() {
    const input = document.getElementById('layoutNameInput');
    if (!input) {
      console.error('Layout name dialog elements not found');
      return;
    }
    input.parentElement.classList.remove('invalid');
    input.value = this.#layoutMetadata.name || '';
    this.hideFileMenu();
    ui('#layoutNameDialog');
  }

  /**
   * Handler for confirming the layout name in the dialog.
   */
  async onConfirmLayoutName() {
    const input = document.getElementById('layoutNameInput');
    const layoutName = input?.value?.trim();

    if (!isValidLayoutName(layoutName)) {
      input.parentElement.classList.add('invalid');
      input.focus();
      return;
    }
    ui('#layoutNameDialog');
    this.setLayoutName(layoutName);
    await this._saveToCloud(layoutName);
  }

  /**
   * Handle click on the layout name button in the toolbar.
   * Swaps the button for an inline text input for renaming.
   */
  onLayoutNameClick() {
    const button = document.getElementById('buttonLayoutName');
    const input = document.getElementById('inputLayoutName');
    if (!button || !input) return;

    this._hideSelectionToolbar()
    this.hideFileMenu();
    input.value = button.textContent;
    button.classList.add('hiddenish');
    input.classList.remove('hidden');
    input.focus();
    input.select();

    const commitRename = async () => {
      input.removeEventListener('blur', commitRename);
      input.removeEventListener('keydown', onKeyDown);
      input.removeEventListener('input', onInput);
      const newName = input.value.trim();
      const authManager = await this._getAuthManager();
      const canCloudSave = (authManager && authManager.isAuthenticated && authManager.hasCloudAccess);
      if (newName.length === 0) {
        if (canCloudSave && this.isCloudLayout()) {
          button.textContent = this.getLayoutName() ?? "Untitled Layout";
        } else {
          this.#layoutMetadata.name = null;
          button.textContent = "Untitled Layout";
        }
      } else if (!this.setLayoutName(newName)) {
        button.textContent = this.getLayoutName() ?? "Untitled Layout";
      }
      input.classList.add('hidden');
      button.classList.remove('hiddenish');
      if (canCloudSave && this.isCloudLayout()) {
        await this._saveToCloud(this.#layoutMetadata.name);
      }
    };

    const onKeyDown = (event) => {
      if (event.key === 'Enter') {
        input.blur();
      } else if (event.key === 'Escape') {
        // Revert — just hide without updating
        button.textContent = this.getLayoutName() ?? "Untitled Layout";
        input.removeEventListener('blur', commitRename);
        input.removeEventListener('keydown', onKeyDown);
        input.removeEventListener('input', onInput);
        input.classList.add('hidden');
        button.classList.remove('hiddenish');
      }
      event.stopPropagation();
    };

    const onInput = (event) => {
      button.textContent = input.value;
      event.stopPropagation();
    }

    input.addEventListener('blur', commitRename);
    input.addEventListener('keydown', onKeyDown);
    input.addEventListener('input', onInput);
  }

  /**
   * Saves the current layout to cloud storage.
   * @param {string} layoutName - The name for the layout
   * @returns {Promise<Boolean>} True if the layout was saved to the cloud
   * @private
   */
  async _saveToCloud(layoutName) {
    if (this.editorMode) {
      showSnackbar('Not available in editor mode', 'error');
      return false;
    }
    const authManager = await this._getAuthManager();
    if (!authManager) {
      showSnackbar('Authentication not available.', 'error');
      return false;
    }

    const cloudFeatures = authManager.getCloudFeatures();
    if (!cloudFeatures || !cloudFeatures.cloudStorage) {
      showSnackbar('Cloud storage not available.', 'error');
      return false;
    }

    // Detect MOCs that only exist locally and offer to upload them first. This
    // must run before anything is serialized: a "Yes" re-keys each MOC's alias
    // to `moc<mocId>`, and the serialized components must reference the new
    // alias. On "No" or any upload failure, abandon the layout save entirely.
    if (!(await this._ensureMocsInCloud()).ok) {
      return false;
    }

    try {
      showSnackbar('Saving to cloud...', 'info');
      /** @type {SerializedLayout} */
      const layoutData = {
        version: CurrentFormatVersion,
        date: Date.now(),
        x: this.workspace.x,
        y: this.workspace.y,
        zoom: this.workspace.scale.x,
        layers: this.layers.map((layer) => layer.serialize()),
        config: this.config.serializeWorkspaceSettings(),
        metadata: {
          name: layoutName
        }
      };

      const mocs = new Map();
      layoutData.layers.forEach(layer => {
        if (layer.mocs !== void 0 && layer.mocs !== null) {
          layer.mocs.forEach(moc => mocs.set(moc, true));
          delete layer.mocs;
        }
      });

      // Get existing layout ID if updating
      const layoutId = this.#layoutMetadata.cloudId || null;
      const result = await cloudFeatures.cloudStorage.saveLayout(
        layoutData,
        layoutName,
        this._mocIdsForAliases(Array.from(mocs.keys())),
        this,
        layoutId
      );
      this.#layoutMetadata.name = layoutName;
      this.#layoutMetadata.cloudId = result.layoutId;
      this.#layoutMetadata.s3Key = result.s3Key;
      this.#layoutMetadata.lastSaved = result.lastSaved;
      this.#layoutMetadata.source = 'cloud';

      showSnackbar('Layout saved to cloud!', 'success');
      this.updateCloudMenuVisibility();
      return true;
    } catch (error) {
      console.error('Failed to save layout to cloud:', error);
      showSnackbar(error.message || 'Failed to save layout.', 'error');
      return false;
    }
  }

  /**
   * Gets the AuthenticationManager instance.
   * @returns {Promise<?AuthenticationManager>} The AuthenticationManager, or
   *   null if the module could not be loaded
   * @private
   */
  async _getAuthManager() {
    try {
      const { AuthenticationManager } = await import('./authenticationController.js');
      return AuthenticationManager.getInstance();
    } catch (error) {
      console.error('Failed to load AuthenticationManager:', error);
      return null;
    }
  }

  /**
   * Updates the visibility of cloud menu items based on authentication state.
   * Called when authentication state changes.
   */
  async updateCloudMenuVisibility() {
    const authManager = await this._getAuthManager();
    const hasCloudAccess = authManager && authManager.isAuthenticated && authManager.hasCloudAccess;

    const cloudSaveBtn = document.getElementById('buttonCloudSave');
    if (cloudSaveBtn) {
      if (hasCloudAccess && !this.readOnly) {
        cloudSaveBtn.classList.remove('hidden');
      } else {
        cloudSaveBtn.classList.add('hidden');
      }
    }

    const mobileCloudSaveBtn = document.getElementById('mobileButtonCloudSave');
    if (mobileCloudSaveBtn) {
      if (hasCloudAccess && !this.readOnly) {
        mobileCloudSaveBtn.classList.remove('hidden');
      } else {
        mobileCloudSaveBtn.classList.add('hidden');
      }
    }

    const shareContainer = document.getElementById('shareButton-container');
    if (!shareContainer) {
      return;
    }
    // Hidden is the default in the markup, and the only outcome a signed-out or
    // read-only visitor can reach, so it is decided here without loading
    // anything. Who among the signed-in may actually see the button is account
    // policy, and lives with the rest of it.
    if (this.readOnly || !authManager || !authManager.isAuthenticated) {
      shareContainer.classList.add('hidden');
      return;
    }
    const cloudLayout = await this.enableCloudLayout();
    if (!cloudLayout) {
      shareContainer.classList.add('hidden');
      return;
    }
    await cloudLayout.applyShareVisibility(shareContainer);
  }

  /**
   * Imports a layout into the controller, including its MOCs, assets, and metadata.
   * @param {SerializedLayout} data Layout data to import
   * @param {LayoutMetadata} [cloudInfo] Optional cloud storage information for layouts from cloud
   */
  async _importLayout(data, cloudInfo = null) {
    if (cloudInfo) {
      // The user's cloud MOCs are registered once at startup, not per layout.
      await this.awaitCloudMocsFor(data);
      const missing = this._unresolvedAliases(data);
      if (missing.length > 0) {
        const dropped = stripMocComponents(data, new Set(missing));
        showSnackbar(
          `${dropped} custom MOC(s) in this layout could not be found, `
          + 'so their pieces were left out.',
          'error',
        );
      }
    }
    if (Array.isArray(data.mocs) && data.mocs.length > 0) {
      await this._loadLayoutMocs(data.mocs);
    }
    const neededAliases = this._extractLayoutAliases(data);
    const unloaded = neededAliases.filter(a => !Assets.cache.has(a));
    // Assets turns a key it does not know into a URL and fetches it, so a type
    // naming a MOC that failed to register (bad textureData) must not reach it.
    // Components are built from the base data, so a type missing from it (such
    // as a MOC refused for reusing an internal alias) must also stop the import
    // here, before reset() clears the current layout.
    const known = new Set(this.trackData.bundles[0].assets.map((track) => track.alias));
    const unregistered = neededAliases.filter((a) => !known.has(a)
      || (!Assets.cache.has(a) && !Assets.resolver.hasKey(a)));
    if (unregistered.length > 0) {
      throw new Error(`Layout uses unavailable components: ${unregistered.join(', ')}`);
    }
    if (unloaded.length > 0) {
      await Assets.load(unloaded);
    }
    if (this._layoutHasPhotos(data) && !Assets.cache.has('photoOutlineSvg')) {
      await Assets.load({ alias: 'photoOutlineSvg', src: 'photo-outline.svg', data: { parseAsGraphicsContext: true } });
    }

    this.undoManager.suppress();
    this.reset(true);

    // Handle metadata from layout data and cloud info
    this.#layoutMetadata = {};
    if (data.metadata) {
      this.setLayoutName(data.metadata.name || null);
    }

    // If loaded from cloud, track cloud-specific metadata. updateCloudMetadata is
    // the single place that knows the full cloud field set, so callers get
    // isPublic/shareCode too rather than a subset.
    if (cloudInfo) {
      this.updateCloudMetadata(cloudInfo);
    } else {
      this.clearCloudMetadata();
    }

    if (data.config) {
      this.config.deserializeWorkspaceSettings(data.config);
      this.checkBackgroundColorChange();
      this.drawGrid();
    }
    data.layers.forEach((layer, index) => {
      if (index > 0) {
        this.newLayer();
      }
      this.#currentLayer.deserialize(layer);
      layer.components.forEach((component) => {
        let newComp = Component.deserialize(this.trackData.bundles[0].assets.find((a) => a.alias == component.type), component, this.layers[index]);
        this.layers[index].addChild(newComp);
      });
      this.layers[index].cleanupGroupDeserialization();
      // Clear between layers
      Connection.connectionDB.clear();
    });
    this._applyPhotosLayerInteractivity();
    if (data.x !== void 0 && data.y !== void 0) {
      this.workspace.position.set(data.x, data.y);
    }
    if (data.zoom !== void 0) {
      this.workspace.scale.set(data.zoom);
      this.drawGrid();
    }
    this.updateLayerList();
    this.undoManager.unsuppress();
    this.undoManager.clear();
  }

  /**
   *
   * @param {SerializedLayout} data
   * @returns {Boolean} True if the data is valid, false otherwise
   */
  static _validateImportData(data) {
    let validations = [
      data,
      data?.version === CurrentFormatVersion,
      data?.date,
      data?.x === undefined || (typeof data?.x === 'number'),
      data?.y === undefined || (typeof data?.y === 'number'),
      data?.zoom === undefined || (typeof data?.zoom === 'number' && data?.zoom > 0.0),
      data?.layers,
      data?.layers?.length > 0,
      // `textureData` is required and `src` is deliberately rejected. This only
      // ever validates untrusted local files, and an embedded data URL is checked
      // by _textureFromDataUrl (magic bytes, mime, decoded size) whereas a `src`
      // URL would be fetched as-is. Server-supplied layouts may use `src`; they
      // are imported without passing through here.
      data?.mocs === undefined || (Array.isArray(data.mocs) && data.mocs.every(moc => moc
        && typeof moc.alias === 'string' && moc.alias.length > 0
        // Non-blank, not merely a string: createComponentBrowser reads `name`
        // for the label, the title and the search filter.
        && typeof moc.name === 'string' && moc.name.trim().length > 0
        && typeof moc.textureData === 'string'
        // Checked before the alias is trusted below: a malformed connection
        // would otherwise only throw once registration was under way.
        && validateSerializedMoc(moc)))
    ]
    if (validations.every(v => v) === false) {
      return false;
    }
    if (data.hasOwnProperty('config') && Configuration.validateImportData(data.config) === false) {
      return false;
    }
    const mocAliases = new Set((data.mocs ?? []).map(moc => moc.alias));
    return data.layers.every(layer => LayoutLayer._validateImportData(layer, mocAliases));
  }

  /**
   * 
   * @param {FederatedPointerEvent} event 
   */
  static onPan(event) {
    if (LayoutController.isPanning === false) {
      const diff = Math.sqrt(event.movementX * event.movementX + event.movementY * event.movementY);
      LayoutController.panDistance += diff;
      if (LayoutController.panDistance < 5) {
        return;
      }
      LayoutController.isPanning = true;
      LayoutController.getInstance()._hideSelectionToolbar();
    }
    this.workspace.position.set(event.global.x - this.panOffset.x, event.global.y - this.panOffset.y);
    this.drawGrid();
  }

  /**
   * 
   * @param {FederatedPointerEvent} event 
   */
  static onDragMove(event) {
    if (LayoutController.dragTarget) {
      if (LayoutController.dragTarget.destroyed) {
        LayoutController.dragTarget = null;
        return;
      }
      if (!LayoutController.dragTarget.isDragging) {
        const diff = Math.sqrt(event.movementX * event.movementX + event.movementY * event.movementY);
        LayoutController.dragDistance += diff;
        let threshold = DRAG_THRESHOLD;
        if (LayoutController.dragTarget.getUsedConnections().length > 0) {
          threshold = DRAG_THRESHOLD_CONNECTION;
        }
        if (LayoutController.dragDistance <= threshold) {
          return;
        }

        if (LayoutController.dragWithAlt) {
          const originalComponent = LayoutController.dragTarget;
          const layer = originalComponent.layer || originalComponent.parent;
          const originalDragStartConnection = originalComponent.dragStartConnection;
          const clonedComponent = originalComponent.clone(layer);
          layer.addChild(clonedComponent);

          LayoutController.dragIsNewComponent = 'duplicate';

          LayoutController.finalizeDraggedComponent(originalComponent);

          if (LayoutController.selectedComponent?.uuid === originalComponent.uuid || LayoutController.selectedComponent === originalComponent) {
            LayoutController.selectComponent(null);
          }
          if (clonedComponent instanceof ComponentGroup) {
            LayoutController.selectComponent(clonedComponent);
          }

          LayoutController.dragTarget = clonedComponent;
          clonedComponent.alpha = 0.5;

          clonedComponent.dragStartConnection = null;
          if (originalDragStartConnection) {
            // Find the closest connection on the clone to match the drag behavior
            const originalDragPos = originalDragStartConnection.getPose();
            let closestDistance = Infinity;
            for (let connection of Array.from(clonedComponent.connections.values())) {
              let distance = connection.getPose().subtract(originalDragPos).magnitude();
              if (clonedComponent.dragStartConnection === null || distance < closestDistance) {
                closestDistance = distance;
                clonedComponent.dragStartConnection = connection;
              }
            }
          }

          clonedComponent.dragStartPos = originalComponent.dragStartPos;
          clonedComponent.dragStartOffset = originalComponent.dragStartOffset;
          clonedComponent.deleteCollisionTree();
          LayoutController.dragWithAlt = false;
        }

        if (!LayoutController.dragWithAlt) {
          LayoutController.preDragPose = LayoutController.dragTarget.getPose().serialize();
          if (LayoutController.dragTarget instanceof ComponentGroup) {
            LayoutController.preDragComponentPoses = LayoutController.dragTarget.getAllComponents().map(c => ({
              componentUuid: c.uuid,
              previousPose: c.getPose().serialize()
            }));
          }
        }
        LayoutController.dragTarget.isDragging = true;
        LayoutController.getInstance()._hideSelectionToolbar();
        LayoutController.dragTarget.closeConnections();
        if (LayoutController.selectedComponent?.uuid !== LayoutController.dragTarget.uuid) {
          LayoutController.selectComponent(null);
        }
      }
      let a = event.getLocalPosition(LayoutController.dragTarget.parent);
      a.x += LayoutController.dragTarget.dragStartPos.x;
      a.y += LayoutController.dragTarget.dragStartPos.y;
      // Snap to grid if enabled
      let gridSize = LayoutController.getInstance().config.snapToSize;
      if (gridSize > 0) {
        const target = LayoutController.dragTarget;
        const type = target.baseData?.type;
        const centerAnchored = !target.dragStartConnection && (
          type === DataTypes.SHAPE ||
          type === DataTypes.TILEABLE ||
          type === DataTypes.PHOTO ||
          type === DataTypes.TEXT
        );
        if (centerAnchored && (target.componentWidth ?? 0) > 0 && (target.componentHeight ?? 0) > 0) {
          // Snap the axis-aligned bounding box's top-left to the grid. This automatically
          // handles both odd-sized components and arbitrary rotations because the AABB
          // dimensions already account for rotation.
          const snapped = LayoutController._snapCenterByAABB(
            a, target.componentWidth, target.componentHeight, target.getPose().angle, gridSize
          );
          a.x = snapped.x;
          a.y = snapped.y;
        } else {
          a.x = Math.round(a.x / gridSize) * gridSize;
          a.y = Math.round(a.y / gridSize) * gridSize;
        }
      }
      a.x += LayoutController.dragTarget.dragStartOffset.x;
      a.y += LayoutController.dragTarget.dragStartOffset.y;
      // TODO: Check for nearby connections and snap to them
      LayoutController.dragTarget.position.set(a.x, a.y);
    }
  }

  /**
   * 
   * @param {FederatedPointerEvent} event 
   */
  static onSelectionMove(event) {
    if (!LayoutController.isSelecting) {
      const diff = Math.sqrt(event.movementX * event.movementX + event.movementY * event.movementY);
      LayoutController.panDistance += diff;
      if (LayoutController.panDistance < 5) {
        return;
      }
      LayoutController.isSelecting = true;
      this.selectBox.visible = true;
      LayoutController.getInstance()._hideSelectionToolbar();
    }
    this._drawSelectBox({x: event.global.x, y: event.global.y});
  }

  /**
   * Finalizes a component after dragging by restoring its visual state and inserting it into the collision tree.
   * @param {Component | ComponentGroup} component - The component to finalize
   */
  static finalizeDraggedComponent(component) {
    component.alpha = 1;
    component.isDragging = false;
    component.dragStartConnection = null;
    component.insertCollisionTree();
    if (Array.from(component.connections.values()).length > 0) {
      let openConnections = component.getOpenConnections();
      if (openConnections.length > 0) {
        let currentLayer = LayoutController.getInstance().currentLayer;
        openConnections.forEach((openCon) => {
          currentLayer.findMatchingConnection(openCon, true);
        });
      }
    }
  }

  static onDragEnd() {
    window.app.stage.off('pointerupoutside', LayoutController.onDragEnd);
    if (LayoutController.dragTarget) {
      window.app.stage.off('pointermove', LayoutController.onDragMove);
      let target = LayoutController.dragTarget;
      LayoutController.finalizeDraggedComponent(target);
      if (LayoutController.dragIsNewComponent) {
        const layer = target.layer || target.parent;
        if (target instanceof ComponentGroup) {
          LayoutController.getInstance().undoManager.record({
            type: 'duplicate_group',
            data: { componentUuids: target.getAllComponents().map(c => c.uuid), layerUuid: layer?.uuid }
          });
        } else {
          LayoutController.getInstance().undoManager.record({
            type: LayoutController.dragIsNewComponent,
            data: { componentUuid: target.uuid, layerUuid: layer?.uuid }
          });
        }
        LayoutController.dragIsNewComponent = null;
        LayoutController.preDragPose = null;
        LayoutController.preDragComponentPoses = null;
      } else if (LayoutController.preDragPose) {
        const currentPose = target.getPose().serialize();
        if (currentPose.x !== LayoutController.preDragPose.x ||
            currentPose.y !== LayoutController.preDragPose.y ||
            currentPose.angle !== LayoutController.preDragPose.angle) {
          const layer = target.layer || target.parent;
          if (LayoutController.preDragComponentPoses) {
            LayoutController.getInstance().undoManager.record({
              type: 'move_group',
              data: {
                layerUuid: layer?.uuid,
                components: LayoutController.preDragComponentPoses
              }
            });
          } else {
            LayoutController.getInstance().undoManager.record({
              type: 'move',
              data: {
                componentUuid: target.uuid,
                layerUuid: layer?.uuid,
                previousPose: LayoutController.preDragPose
              }
            });
          }
        }
        LayoutController.preDragPose = null;
        LayoutController.preDragComponentPoses = null;
      }
      LayoutController.dragTarget = null;
      LayoutController.dragDistance = 0;
      LayoutController.dragWithAlt = false;
      LayoutController.dragIsNewComponent = null;
    } else {
      window.app.stage.off('pointermove', LayoutController.onPan);
      window.app.stage.off('pointermove', LayoutController.onSelectionMove);
      if (LayoutController.isPanning) {
        LayoutController.isPanning = false;
        LayoutController.getInstance().updateCursor();
      } else if (LayoutController.isSelecting) {
        LayoutController.isSelecting = false;
        LayoutController.getInstance().selectBox.visible = false;
        // Select components within selection box using permanent group-aware processing
        const selectionBox = LayoutController.getInstance().selectBox;
        const layer = LayoutController.getInstance().currentLayer;
        let min = layer.toLocal({x: selectionBox.bounds.minX, y: selectionBox.bounds.minY});
        let max = layer.toLocal({x: selectionBox.bounds.maxX, y: selectionBox.bounds.maxY});
        let a = layer.tree.search({
          minX: min.x,
          minY: min.y,
          maxX: max.x,
          maxY: max.y
        });
        // Extract components from search results and process through permanent group logic
        const components = a.map(item => item.component);
        const selected = LayoutController.selectedComponent;
        if (components.length > 0 && selected instanceof ComponentGroup && selected.isTemporary) {
          LayoutController.selectComponent(null);
        }
        const selectionTarget = LayoutController.getInstance().processSelectionBoxResults(components);
        if (selectionTarget) {
          LayoutController.selectComponent(selectionTarget);
        }
      } else if (LayoutController.selectedComponent) {
        LayoutController.selectComponent(null);
      }
    }
    if (LayoutController.selectedComponent) {
      LayoutController.getInstance()._showSelectionToolbar();
      LayoutController.getInstance()._positionSelectionToolbar();
    }
  }

  /**
   * 
   * @param {FederatedPointerEvent} event 
   */
  static onPinch(event) {
    if (LayoutController.eventCache.size < 2) {
      return;
    }
    LayoutController.eventCache.set(event.nativeEvent.pointerId, event.nativeEvent);
    let eventArray = Array.from(LayoutController.eventCache.values());
    // Calculate the distance between the two pointers
    let curDiff = Math.sqrt(
      Math.pow(eventArray[1].clientX - eventArray[0].clientX, 2) +
      Math.pow(eventArray[1].clientY - eventArray[0].clientY, 2)
    );
    if (LayoutController.previousPinchDistance > 0) {
      const preScale = this.workspace.scale.x;
      if (curDiff > LayoutController.previousPinchDistance) {
        this.workspace.scale.set(this.workspace.scale.x * 1.05);
      } else if (curDiff < LayoutController.previousPinchDistance) {
        this.workspace.scale.set(this.workspace.scale.x / 1.05);
      }
      const scaleChange = this.workspace.scale.x / preScale;
      const midPoint = new Point(
        (eventArray[0].clientX + eventArray[1].clientX) / 2,
        (eventArray[0].clientY + eventArray[1].clientY) / 2
      );
      const postPos = new Point(
        (midPoint.x - this.workspace.x) * scaleChange + this.workspace.x,
        (midPoint.y - this.workspace.y) * scaleChange + this.workspace.y
      );
      this.workspace.position.set(this.workspace.x + midPoint.x - postPos.x, this.workspace.y + midPoint.y - postPos.y);
      this.drawGrid();
      LayoutController.getInstance()._positionSelectionToolbar();
    }
    LayoutController.previousPinchDistance = curDiff;
  }

  /**
   * Fully reset multi-touch tracking state and detach all touch listeners.
   * @static
   */
  static _clearTouchTracking() {
    LayoutController.eventCache.clear();
    LayoutController.previousPinchDistance = -1;
    const stage = window.app.stage;
    stage.off('touchend', LayoutController.onTouchEnd);
    stage.off('touchendoutside', LayoutController.onTouchEnd);
    stage.off('touchmove', LayoutController.onPinch);
  }

  /**
   * Handler for the touchend event that manages touch interaction cleanup.
   * Removes the touch point from the event cache and cleans up event listeners
   * when all touch points are released. Also resets pinch gesture tracking
   * when fewer than 2 touch points remain.
   * @param {FederatedPointerEvent} event - The touch event containing the released pointer
   * @static
   */
  static onTouchEnd(event) {
    LayoutController.eventCache.delete(event.nativeEvent.pointerId);
    if (LayoutController.eventCache.size === 0) {
      LayoutController._clearTouchTracking();
    } else if (LayoutController.eventCache.size < 2) {
      LayoutController.previousPinchDistance = -1;
      window.app.stage.off('touchmove', LayoutController.onPinch);
      if (LayoutController.selectedComponent) {
        LayoutController.getInstance()._showSelectionToolbar();
        LayoutController.getInstance()._positionSelectionToolbar();
      }
    }
  }

  /**
   * Select a component and highlight it.
   * @param {Component | ComponentGroup} component - The component to select.
   */
  static selectComponent(component) {
    if (LayoutController.selectedComponent) {
      if (component && component.group && LayoutController.selectedComponent instanceof ComponentGroup && LayoutController.selectedComponent.uuid === component.group.uuid) {
        return;
      }
      LayoutController.selectedComponent.tint = 0xffffff;
      if (LayoutController.selectedComponent instanceof ComponentGroup && LayoutController.selectedComponent.isTemporary) {
        LayoutController.selectedComponent.destroy();
      }
    }
    LayoutController.selectedComponent = component;
    if (LayoutController.selectedComponent) {
      if (LayoutController.selectedComponent.group) {
        LayoutController.selectedComponent = LayoutController.selectedComponent.group;
      }
      LayoutController.selectedComponent.tint = 0xffff00;
      // Show and position toolbar when a component is selected
      const inst = LayoutController.getInstance();
      inst._showSelectionToolbar();
      inst._positionSelectionToolbar();
    } else {
      // Hide toolbar when nothing selected
      try {
        LayoutController.getInstance()._hideSelectionToolbar();
      } catch (error) {
        return;
      }
    }
  }

  /**
   * Toggle a component in or out of the current selection (Ctrl/Cmd + click).
   * Permanent groups are always added or removed as a whole; a component is never
   * pulled out of a permanent group by this operation.
   * @param {Component} component - The component that was clicked.
   */
  static toggleSelectComponent(component) {
    const selected = LayoutController.selectedComponent;
    const unit = component.getTopGroup();

    // Nothing selected, so behave like a normal click.
    if (!selected) {
      LayoutController.selectComponent(unit);
      return;
    }

    if (selected instanceof ComponentGroup && selected.isTemporary) {
      const member = selected.findComponent(component);
      if (member) {
        member.tint = 0xffffff;
        selected.removeComponent(member);
        if (selected.destroyed) {
          LayoutController.selectComponent(null);
          return;
        }
        if (selected.components.length === 1) {
          const remaining = selected.components[0];
          selected.removeComponent(remaining);
          LayoutController.selectComponent(remaining);
          return;
        }
      } else {
        selected.addComponent(unit);
      }
      selected.tint = 0xffff00;
      const inst = LayoutController.getInstance();
      inst._showSelectionToolbar();
      inst._positionSelectionToolbar();
      return;
    }

    if (selected.uuid === unit.uuid) {
      LayoutController.selectComponent(null);
      return;
    }

    LayoutController.selectComponent(null);
    const tempGroup = new ComponentGroup(true);
    tempGroup.addComponent(selected);
    tempGroup.addComponent(unit);
    LayoutController.selectComponent(tempGroup);
  }

  bringSelectedComponentToFront() {
    this.hideFileMenu();
    if (LayoutController.selectedComponent) {
      if (LayoutController.selectedComponent.locked) {
        return;
      }
      const comp = LayoutController.selectedComponent;
      if (comp instanceof Component) {
        const previousIndex = this.currentLayer.children.indexOf(comp);
        this.currentLayer.setChildIndex(comp, this.currentLayer.children.length - 2);
        this.undoManager.record({
          type: 'zorder',
          data: { componentUuid: comp.uuid, layerUuid: this.currentLayer.uuid, previousIndex }
        });
      } else if (comp instanceof ComponentGroup) {
        const components = comp.getAllComponents().map(c => ({
          componentUuid: c.uuid,
          previousIndex: this.currentLayer.children.indexOf(c)
        }));
        comp.bringToFront();
        this.undoManager.record({
          type: 'zorder_group',
          data: { layerUuid: this.currentLayer.uuid, components }
        });
      }
    }
  }

  sendSelectedComponentToBack() {
    this.hideFileMenu();
    if (LayoutController.selectedComponent) {
      if (LayoutController.selectedComponent.locked) {
        return;
      }
      const comp = LayoutController.selectedComponent;
      if (comp instanceof Component) {
        const previousIndex = this.currentLayer.children.indexOf(comp);
        this.currentLayer.setChildIndex(comp, 0);
        this.undoManager.record({
          type: 'zorder',
          data: { componentUuid: comp.uuid, layerUuid: this.currentLayer.uuid, previousIndex }
        });
      } else if (comp instanceof ComponentGroup) {
        const components = comp.getAllComponents().map(c => ({
          componentUuid: c.uuid,
          previousIndex: this.currentLayer.children.indexOf(c)
        }));
        comp.sendToBack();
        this.undoManager.record({
          type: 'zorder_group',
          data: { layerUuid: this.currentLayer.uuid, components }
        });
      }
    }
  }

  copySelectedComponent() {
    this.hideFileMenu();
    if (LayoutController.selectedComponent) {
      if (this.copiedComponent) {
        if (this.copiedComponent instanceof ComponentGroup && this.copiedComponent.isTemporary) {
          this.copiedComponent.isTemporary = false;
        }
        this.copiedComponent.destroy();
        this.copiedComponent = null;
      }
      this.copiedComponent = LayoutController.selectedComponent.clone();
    }
  }

  pasteComponent() {
    this.hideFileMenu();
    if (this.copiedComponent) {
      this.duplicateComponent(this.copiedComponent);
    }
  }

  /**
   * Delete a component from the layout.
   * @param {Component} component - The component to delete.
   */
  deleteComponent(component) {
    if (component?.locked) {
      return;
    }
    if (this.editorMode && LayoutController.editorController) {
      const editor = LayoutController.editorController;
      if (component === editor.newComp || editor.testComps?.includes(component)) {
        return;
      }
    }
    const layer = component.layer || component.parent;
    const layerUuid = layer?.uuid;
    if (component instanceof ComponentGroup) {
      this.#deleteComponentGroup(component, layer, layerUuid);
      return;
    }
    const childIndex = layer ? layer.children.indexOf(component) : -1;
    const serialized = component.serialize();
    const baseDataAlias = component.baseData.alias;
    if (LayoutController.selectedComponent === component) {
      LayoutController.selectedComponent = null;
      this._hideSelectionToolbar();
    }
    if (this.copiedComponent === component) {
      this.copiedComponent = null;
    }
    component.destroy();
    this.undoManager.record({
      type: 'delete',
      data: { serialized, baseDataAlias, childIndex, layerUuid }
    });
    component = null;
  }

  #deleteComponentGroup(component, layer, layerUuid) {
    const wasTemporary = component.isTemporary;
    if (wasTemporary) {
      component.isTemporary = false;
    }
    const allComponents = component.getAllComponents();
    const components = allComponents.map(comp => ({
      baseDataAlias: comp.baseData.alias,
      serialized: comp.serialize(),
      childIndex: layer ? layer.children.indexOf(comp) : -1
    }));
    const groups = [];
    const collectGroups = (group) => {
      groups.push(group.serialize());
      for (const child of group.components) {
        if (child instanceof ComponentGroup) {
          collectGroups(child);
        }
      }
    };
    collectGroups(component);
    const parentGroupUuid = groups[0].group || null;
    delete groups[0].group;
    if (LayoutController.selectedComponent === component) {
      LayoutController.selectedComponent = null;
      this._hideSelectionToolbar();
    }
    if (this.copiedComponent === component) {
      this.copiedComponent = null;
    }
    this.undoManager.suppress();
    component.destroy();
    this.undoManager.unsuppress();
    this.undoManager.record({
      type: 'delete_group',
      data: { layerUuid, temporary: wasTemporary, parentGroupUuid, components, groups }
    });
  }
  
  deleteSelectedComponent() {
    this.hideFileMenu();
    if (LayoutController.selectedComponent) {
      if (LayoutController.selectedComponent.locked) {
        return;
      }
      let nextComp = LayoutController.selectedComponent.getAdjacentComponent();
      this.deleteComponent(LayoutController.selectedComponent);
      if (nextComp) {
        LayoutController.selectComponent(nextComp);
      }
    }
  }

  /**
   * Duplicate a component and add it to the layout.
   * @param {Component | ComponentGroup} component - The component to duplicate.
   */
  duplicateComponent(component) {
    if (!component) return;
    /** @type {?Component | ComponentGroup} */
    let connectTo = null;
    if (LayoutController.selectedComponent) {
      connectTo = LayoutController.selectedComponent;
    }
    /** @type {Component | ComponentGroup} */
    let clone = component.clone(this.currentLayer, connectTo);
    // FIXME: This should only be looking at used external connections
    if (!LayoutController.selectedComponent && clone.getUsedConnections().length === 0) {
      let newPos = this._newComponentPosition(clone.baseData, clone.getPose().angle, {
        width: clone.componentWidth,
        height: clone.componentHeight
      });
      clone.deleteCollisionTree();
      clone.position.set(newPos.x, newPos.y);
      clone.insertCollisionTree();
    }
    this.currentLayer.addChild(clone);
    let openConnections = clone.getOpenConnections();
    if (openConnections.length < Array.from(clone.connections.values()).length) {
      openConnections.forEach((openCon) => {
        this.currentLayer.findMatchingConnection(openCon, true);
      });
    }
    if (clone instanceof ComponentGroup) {
      this.undoManager.record({
        type: 'duplicate_group',
        data: { componentUuids: clone.getAllComponents().map(c => c.uuid), layerUuid: this.currentLayer.uuid }
      });
    } else {
      this.undoManager.record({
        type: 'duplicate',
        data: { componentUuid: clone.uuid, layerUuid: this.currentLayer.uuid }
      });
    }
    LayoutController.selectComponent(clone);
  }

  duplicateSelectedComponent() {
    this.hideFileMenu();
    if (!LayoutController.selectedComponent) {
      return;
    }
    this.duplicateComponent(LayoutController.selectedComponent);
  }

  editSelectedComponent() {
    this.hideFileMenu();
    if (LayoutController.selectedComponent && LayoutController.selectedComponent.size === 1) {
      if (LayoutController.selectedComponent.locked) {
        return;
      }
      if (LayoutController.selectedComponent.baseData.onbp !== undefined) {
        this.showStructureColorDialog();
      } else if (LayoutController.selectedComponent.baseData.type === DataTypes.TILEABLE) {
        this.showCreateCustomComponentDialog(LayoutController.selectedComponent.baseData.type, true, LayoutController.selectedComponent.baseData.name);
      } else if (LayoutController.selectedComponent.baseData.type === DataTypes.PHOTO) {
        this.showPhotoDialog(true);
      } else {
        this.showCreateCustomComponentDialog(LayoutController.selectedComponent.baseData.type, true);
      }
    }
  }

  /**
   * Rotate the selected component.
   * @param {Boolean} [left=false] If true, rotate left (counter-clockwise); otherwise, rotate right (clockwise).
   * @see {@link LayoutController.selectedComponent}
   * @see {@link Component.rotate}
   */
  rotateSelectedComponent(left = false) {
    const rotationAngle = Math.PI / 8;
    this.hideFileMenu();
    if (!LayoutController.selectedComponent) {
      if (LayoutController.dragTarget) {
        LayoutController.dragTarget.rotate(left ? -rotationAngle : rotationAngle);
      }
      return;
    }
    if (LayoutController.selectedComponent.locked) {
      return;
    }
    const comp = LayoutController.selectedComponent;
    const layer = comp.layer || comp.parent;
    if (comp instanceof ComponentGroup) {
      const componentPoses = comp.getAllComponents().map(c => ({
        componentUuid: c.uuid,
        previousPose: c.getPose().serialize()
      }));
      comp.rotate(left ? -rotationAngle : rotationAngle);
      this.undoManager.record({
        type: 'rotate_group',
        data: { layerUuid: layer?.uuid, components: componentPoses }
      });
    } else {
      const usedConnections = comp.getUsedConnections();
      const previousPose = comp.getPose().serialize();
      const previousState = usedConnections.length === 1 ? comp.serialize() : null;
      const childIndex = usedConnections.length === 1 ? layer.children.indexOf(comp) : -1;
      comp.rotate(left ? -rotationAngle : rotationAngle);
      this.undoManager.record({
        type: 'rotate',
        data: { componentUuid: comp.uuid, layerUuid: layer?.uuid, previousPose, previousState, childIndex }
      });
    }
    this._positionSelectionToolbar();
  }

  /**
   * Toggle horizontal flip on the selected component. Only components in the
   * "structures" category can be flipped. Records an undo entry.
   */
  flipSelectedComponent() {
    this.hideFileMenu();
    const comp = LayoutController.selectedComponent;
    if (!comp || !(comp instanceof Component) || comp.destroyed) return;
    if (!comp.canFlip() || comp.locked) return;
    const layer = comp.layer || comp.parent;
    const wasFlipped = comp.flipped;
    this.undoManager.record({
      type: 'flip',
      data: { componentUuid: comp.uuid, layerUuid: layer?.uuid, wasFlipped }
    });
    comp.flipped = !wasFlipped;
    this._showSelectionToolbar();
    this._positionSelectionToolbar();
  }

  /**
   * Lock the selected component to prevent editing operations.
   */
  lockComponent() {
    this.hideFileMenu();
    if (!LayoutController.selectedComponent) {
      return;
    }
    const comp = LayoutController.selectedComponent;
    const layer = comp.layer || comp.parent;
    if (comp instanceof ComponentGroup) {
      if (comp.isTemporary) {
        const members = comp.components.map(child => {
          if (child instanceof ComponentGroup) {
            return { type: 'group', memberComponentUuid: child.getAllComponents()[0]?.uuid, groupUuid: child.uuid, wasLocked: child.locked };
          }
          return { type: 'component', componentUuid: child.uuid, wasLocked: child.locked };
        });
        this.undoManager.record({
          type: 'lock_temp_group',
          data: { layerUuid: layer?.uuid, members }
        });
      } else {
        this.undoManager.record({
          type: 'lock_perm_group',
          data: { groupUuid: comp.uuid, layerUuid: layer?.uuid, memberComponentUuid: comp.getAllComponents()[0]?.uuid, wasLocked: false }
        });
      }
    } else {
      this.undoManager.record({
        type: 'lock',
        data: { componentUuid: comp.uuid, layerUuid: layer?.uuid, wasLocked: false }
      });
    }
    comp.locked = true;
    this._showSelectionToolbar();
    this._positionSelectionToolbar();
  }

  /**
   * Unlock the selected component to allow editing operations.
   */
  unlockComponent() {
    this.hideFileMenu();
    if (!LayoutController.selectedComponent) {
      return;
    }
    const comp = LayoutController.selectedComponent;
    const layer = comp.layer || comp.parent;
    if (comp instanceof ComponentGroup) {
      if (comp.isTemporary) {
        const members = comp.components.map(child => {
          if (child instanceof ComponentGroup) {
            return { type: 'group', memberComponentUuid: child.getAllComponents()[0]?.uuid, groupUuid: child.uuid, wasLocked: child.locked };
          }
          return { type: 'component', componentUuid: child.uuid, wasLocked: child.locked };
        });
        this.undoManager.record({
          type: 'lock_temp_group',
          data: { layerUuid: layer?.uuid, members }
        });
      } else {
        this.undoManager.record({
          type: 'lock_perm_group',
          data: { groupUuid: comp.uuid, layerUuid: layer?.uuid, memberComponentUuid: comp.getAllComponents()[0]?.uuid, wasLocked: true }
        });
      }
    } else {
      this.undoManager.record({
        type: 'lock',
        data: { componentUuid: comp.uuid, layerUuid: layer?.uuid, wasLocked: true }
      });
    }
    comp.locked = false;
    this._showSelectionToolbar();
    this._positionSelectionToolbar();
  }

  /**
   * Convert a temporary ComponentGroup to permanent.
   */
  makeGroupPermanent() {
    this.hideFileMenu();
    const selected = LayoutController.selectedComponent;
    if (!selected || !selected.isTemporary) {
      return;
    }
    if (selected.hasLockedComponents()) {
      return;
    }
    const layer = selected.layer || selected.parent;
    const allComponents = selected.getAllComponents();
    this.undoManager.record({
      type: 'group',
      data: {
        groupUuid: selected.uuid,
        layerUuid: layer?.uuid,
        memberComponentUuid: allComponents[0]?.uuid
      }
    });
    selected.isTemporary = false;
    this._showSelectionToolbar();
  }

  /**
   * Ungroup a permanent ComponentGroup.
   */
  ungroupComponents() {
    this.hideFileMenu();
    const selected = LayoutController.selectedComponent;
    if (!selected || selected.isTemporary) {
      return;
    }
    const layer = selected.layer || selected.parent;
    const componentUuids = selected.components.map(child => {
      if (child instanceof ComponentGroup) {
        return child.getAllComponents()[0]?.uuid;
      }
      return child.uuid;
    }).filter(Boolean);
    this.undoManager.record({
      type: 'ungroup',
      data: {
        groupUuid: selected.uuid,
        layerUuid: layer?.uuid,
        componentUuids
      }
    });
    selected.isTemporary = true;
    this._showSelectionToolbar();
  }

  /**
   * Select all components on the current layer.
   * Creates a temporary ComponentGroup containing all components.
   */
  selectAll() {
    this.hideFileMenu();

    const allComponents = [];
    this.currentLayer.children.forEach(child => {
      if (child instanceof Component) {
        allComponents.push(child);
      }
    });

    if (allComponents.length === 0) {
      return;
    }

    const selected = LayoutController.selectedComponent;
    if (selected instanceof ComponentGroup && selected.isTemporary) {
      LayoutController.selectComponent(null);
    }

    const selectionTarget = this.processSelectionBoxResults(allComponents);
    if (selectionTarget) {
      LayoutController.selectComponent(selectionTarget);
    }
  }

  /**
   * Select all components that are connected to the currently selected component.
   * Creates a temporary ComponentGroup containing the selected component and all
   * components connected to it (following connections recursively).
   * 
   * If the selected component is part of a permanent group, adds that group and
   * follows any external connections from the group.
   * 
   * Does nothing if there are no connections or all connections are unconnected.
   */
  selectConnected() {
    this.hideFileMenu();

    // Get the currently selected component or group
    const selected = LayoutController.selectedComponent;
    if (!selected) {
      return;
    }

    // Track if we started with a temporary group to reuse it
    let existingTempGroup = null;

    // Determine the starting point(s) for connection traversal
    let startingItems = [];
    if (selected instanceof ComponentGroup) {
      if (selected.isTemporary) {
        // For temporary groups, start with all components in the group
        // and remember the group so we can reuse it
        existingTempGroup = selected;
        startingItems = selected.components;
      } else {
        // For permanent groups, start with the group itself
        startingItems = [selected];
      }
    } else {
      // If a single component is selected, use it
      startingItems = [selected];
    }

    if (startingItems.length === 0) {
      return;
    }

    // Check if there are any actual connections first
    let hasConnections = false;
    for (const item of startingItems) {
      if (item instanceof ComponentGroup) {
        for (const connection of item.connections.values()) {
          if (connection.otherConnection) {
            hasConnections = true;
            break;
          }
        }
      } else if (item instanceof Component) {
        for (const connection of item.connections.values()) {
          if (connection.otherConnection) {
            hasConnections = true;
            break;
          }
        }
      }
      if (hasConnections) break;
    }

    // If no connections exist, do nothing
    if (!hasConnections) {
      return;
    }

    // Collect all connected components
    const connectedComponents = new Set();
    const visited = new Set();
    const queue = [...startingItems];

    while (queue.length > 0) {
      const current = queue.shift();

      // Skip if already visited
      if (visited.has(current.uuid)) {
        continue;
      }
      visited.add(current.uuid);

      if (current instanceof ComponentGroup && !current.isTemporary) {
        // Add the permanent group itself
        connectedComponents.add(current);

        // Follow external connections from the group
        for (const connection of current.connections.values()) {
          if (connection.otherConnection) {
            const otherComponent = connection.otherConnection.component;
            // Check if the other component is outside the group
            const isExternal = otherComponent.group?.uuid !== current.uuid;
            if (isExternal) {
              // If the other component is in a permanent group, add the group
              if (otherComponent.group && !otherComponent.group.isTemporary) {
                if (!visited.has(otherComponent.group.uuid)) {
                  queue.push(otherComponent.group);
                }
              } else {
                if (!visited.has(otherComponent.uuid)) {
                  queue.push(otherComponent);
                }
              }
            }
          }
        }
      } else if (current instanceof Component) {
        // Check if component is part of a permanent group
        if (current.group && !current.group.isTemporary) {
          // Add the permanent group and process it
          if (!visited.has(current.group.uuid)) {
            queue.push(current.group);
          }
        } else {
          // Add the individual component
          connectedComponents.add(current);

          // Follow all connections
          for (const connection of current.connections.values()) {
            if (connection.otherConnection) {
              const otherComponent = connection.otherConnection.component;
              // If the other component is in a permanent group, add the group
              if (otherComponent.group && !otherComponent.group.isTemporary) {
                if (!visited.has(otherComponent.group.uuid)) {
                  queue.push(otherComponent.group);
                }
              } else {
                if (!visited.has(otherComponent.uuid)) {
                  queue.push(otherComponent);
                }
              }
            }
          }
        }
      }
    }

    // If no connected components found, do nothing
    if (connectedComponents.size === 0) {
      return;
    }

    // Convert to array for processing
    const componentsArray = Array.from(connectedComponents);

    // If we started with a temporary group, add new components to it
    if (existingTempGroup) {
      // Add any new components that aren't already in the group
      componentsArray.forEach(component => {
        // Skip if already in the existing group
        if (existingTempGroup.uuid !== component.group?.uuid) {
          existingTempGroup.addComponent(component);
        }
      });
      // Update visual selection
      existingTempGroup.tint = 0xffff00;
      this._showSelectionToolbar();
      this._positionSelectionToolbar();
    } else {
      // Process the selection using the same logic as drag selection
      const selectionTarget = this.processSelectionBoxResults(componentsArray);
      if (selectionTarget) {
        LayoutController.selectComponent(selectionTarget);
      }
    }
  }

  /**
   * Processes selection box results to respect permanent group boundaries.
   * Analyzes components found in selection box and determines appropriate selection strategy.
   * @param {Array<Component>} components - Components found in selection box
   * @returns {Component|ComponentGroup|null} - The appropriate selection target
   */
  processSelectionBoxResults(components) {
    if (!components || components.length === 0) {
      return null;
    }

    if (components.length === 1) {
      const component = components[0];
      return component.group && !component.group.isTemporary ? component.group : component;
    }

    // Collect unique permanent ComponentGroups that have components in the selection
    const affectedPermanentGroups = new Set();
    const individualComponents = [];

    components.forEach(component => {
      if (component.group && !component.group.isTemporary) {
        affectedPermanentGroups.add(component.group);
      } else {
        individualComponents.push(component);
      }
    });

    const permanentGroupsArray = Array.from(affectedPermanentGroups);

    // Case 1: Only one permanent group affected and no individual components
    // Select the permanent group directly without creating a temporary group
    if (permanentGroupsArray.length === 1 && individualComponents.length === 0) {
      return permanentGroupsArray[0];
    }

    // Case 2: Multiple permanent groups or mix of permanent groups and individual components
    // Create a temporary group containing the permanent groups and individual components
    if (permanentGroupsArray.length > 0 || individualComponents.length > 1) {
      const tempGroup = new ComponentGroup(true);
      permanentGroupsArray.forEach(permanentGroup => {
        tempGroup.addComponent(permanentGroup);
      });
      individualComponents.forEach(component => {
        tempGroup.addComponent(component);
      });
      return tempGroup;
    }

    // Case 3: Only individual components (no permanent groups)
    // This follows existing logic - single component or temporary group
    if (individualComponents.length === 1) {
      return individualComponents[0];
    } else if (individualComponents.length > 1) {
      const tempGroup = new ComponentGroup(true);
      individualComponents.forEach(component => {
        tempGroup.addComponent(component);
      });
      return tempGroup;
    }

    return null;
  }

  /**
   * Create a new layer and set it as the active layer.
   */
  newLayer() {
    this.currentLayer = new LayoutLayer();
    this.layers.push(this.#currentLayer);
    this.workspace.addChild(this.#currentLayer);

    let layerNumber = this.layers.length;
    let layerName = `Layer ${layerNumber}`;
    while (this.layers.some(layer => layer.label === layerName)) {
      layerNumber++;
      layerName = `Layer ${layerNumber}`;
    }
    this.#currentLayer.label = layerName;

    if (this.readOnly === true) {
      this.#currentLayer.eventMode = 'none';
      this.#currentLayer.interactiveChildren = false;
    }
    this._applyPhotosLayerInteractivity();
    this.undoManager.record({
      type: 'layer_add',
      data: { layerUuid: this.#currentLayer.uuid }
    });
    LayoutController.selectComponent(null);
    this.updateLayerList();
  }

  /**
   * Initialize the UI for the layer management.
   */
  initLayerUI() {
    document.getElementById('layerAdd').addEventListener('click', this.newLayer.bind(this));
    document.getElementById('mobileLayerAdd').addEventListener('click', this.newLayer.bind(this));

    /** @type {HTMLUListElement} */
    const layerList = document.getElementById('layerList');
    const mobileLayerList = document.getElementById('mobileLayerList');
    layerList.addEventListener('slip:beforeswipe', (e) => {e.preventDefault();}, false);
    mobileLayerList.addEventListener('slip:beforeswipe', (e) => {e.preventDefault();}, false);
    layerList.addEventListener('slip:beforewait', (e) => {
      if (e.target.className.indexOf('instant') > -1) e.preventDefault();
    }, false);
    mobileLayerList.addEventListener('slip:beforewait', (e) => {
      if (e.target.className.indexOf('instant') > -1) e.preventDefault();
    }, false);
    layerList.addEventListener('slip:reorder', (e) => {
      const previousOrder = this.layers.map(l => l.uuid);
      const oppIndex = this.layers.length - 1 - e.detail.originalIndex;
      const oppSpliceIndex = this.layers.length - 1 - e.detail.spliceIndex;
      const layer = this.layers[oppIndex];
      this.layers.splice(oppIndex, 1);
      this.layers.splice(oppSpliceIndex, 0, layer);
      e.target.parentNode.insertBefore(e.target, e.detail.insertBefore);
      this.workspace.setChildIndex(layer, oppSpliceIndex);
      this.undoManager.record({
        type: 'layer_reorder',
        data: { previousOrder }
      });
      this.updateLayerList();
    }, false);
    mobileLayerList.addEventListener('slip:reorder', (e) => {
      const previousOrder = this.layers.map(l => l.uuid);
      const oppIndex = this.layers.length - 1 - e.detail.originalIndex;
      const oppSpliceIndex = this.layers.length - 1 - e.detail.spliceIndex;
      const layer = this.layers[oppIndex];
      this.layers.splice(oppIndex, 1);
      this.layers.splice(oppSpliceIndex, 0, layer);
      e.target.parentNode.insertBefore(e.target, e.detail.insertBefore);
      this.workspace.setChildIndex(layer, oppSpliceIndex);
      this.undoManager.record({
        type: 'layer_reorder',
        data: { previousOrder }
      });
      this.updateLayerList();
    }, false);
    new Slip(layerList);
    new Slip(mobileLayerList);
    this.updateLayerList();
    document.getElementById('saveLayerDialog').addEventListener('click', this.onSaveLayerName.bind(this));
    const layerNameNode = document.getElementById('layerName');
    layerNameNode.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        this.onSaveLayerName();
      }
      if (event.key === 'Escape') {
        ui("#editLayerDialog");
      }
      event.stopPropagation();
    });
    layerNameNode.addEventListener('input', (event) => {
      if (event.target.value.length > 0) {
        event.target.parentElement.classList.remove('invalid');
      }
    });
  }

  /**
   * 
   * @param {Event} event 
   */
  onToggleLayerVisibility(event) {
    let index = parseInt(event.currentTarget.dataset.layer);
    console.log(`Toggle Layer ${index}`);
    let layer = this.layers[index];
    layer.visible = !layer.visible;
    this.updateLayerList();
  }

  /**
   * 
   * @param {Event} event 
   */
  onDeleteLayer(event) {
    let index = parseInt(event.currentTarget.dataset.layer);
    console.log(`Delete Layer ${index}`);
    if (this.layers.length > 1) {
      let tempLayer = this.layers[index];
      this.undoManager.record({
        type: 'layer_delete',
        data: {
          layerUuid: tempLayer.uuid,
          layerIndex: index,
          serializedLayer: tempLayer.serialize()
        }
      });
      this.layers.splice(index, 1);
      if (this.#currentLayer === tempLayer) {
        this.currentLayer = this.layers[0];
      }
      if (LayoutController.selectedComponent && LayoutController.selectedComponent.layer === tempLayer) {
        LayoutController.selectComponent(null);
      }
      this.workspace.removeChild(tempLayer);
      tempLayer.destroy();
      tempLayer = null;
      this.updateLayerList();
    }
  }

  /**
   * 
   * @param {Event} event 
   */
  onEditLayer(event) {
    let index = parseInt(event.currentTarget.dataset.layer);
    console.log(`Edit Layer ${index}`);
    const layerNameNode = document.getElementById('layerName');
    const layerOpacityNode = document.getElementById('layerOpacity');
    layerNameNode.parentElement.classList.remove('invalid');
    document.getElementById('layerNameError').innerText = '';
    layerNameNode.value = this.layers[index].label;
    layerNameNode.setAttribute('data-layer', index);
    layerOpacityNode.value = Math.round(this.layers[index].alpha * 100);
    this.hideFileMenu();
    ui("#editLayerDialog");
  }

  onSaveLayerName() {
    const layerNameNode = document.getElementById('layerName');
    const layerOpacityNode = document.getElementById('layerOpacity');
    let layerName = layerNameNode.value;
    let layerOpacity = parseInt(layerOpacityNode.value, 10);
    let index = parseInt(layerNameNode.getAttribute('data-layer'));
    if (layerName.length === 0) {
      document.getElementById('layerNameError').innerText = "Layer name cannot be empty";
      layerNameNode.parentElement.classList.add('invalid');
      layerNameNode.focus();
      return;
    }
    // Ensure opacity is within valid range
    layerOpacity = Math.max(0, Math.min(100, layerOpacity));
    const layer = this.layers[index];
    this.undoManager.record({
      type: 'layer_edit',
      data: {
        layerUuid: layer.uuid,
        previousName: layer.label,
        previousOpacity: layer.alpha
      }
    });
    layer.label = layerName;
    layer.alpha = layerOpacity / 100;
    this._applyPhotosLayerInteractivity();
    this.updateLayerList();
    ui("#editLayerDialog");
  }

  /**
   * Update the layer list in the UI.
   */
  updateLayerList() {
    /** @type {HTMLUListElement} */
    const layerList = document.getElementById('layerList');
    /** @type {HTMLUListElement} */
    const mobileLayerList = document.getElementById('mobileLayerList');
    layerList.innerHTML = '';
    mobileLayerList.innerHTML = '';
    this.layers.forEach((layer, index) => {
      const layerItem = document.createElement('li');
      const layerVisible = layer.visible ? '' : '_off';
      let itemHtml = "";
      if (this.readOnly === false) {
        itemHtml += "<i class=\"instant\">drag_indicator</i>";
      }
      itemHtml += `<i class="visible" data-layer="${index}">visibility${layerVisible}</i><div class="max truncate" data-layer="${index}"></div>`;
      if (this.readOnly === false) {
        itemHtml += `<i class="edit" data-layer="${index}">edit</i><i class="delete" data-layer="${index}">delete</i>`;
      }
      layerItem.innerHTML = itemHtml;
      layerItem.querySelector('div.max.truncate').textContent = layer.label;
      if (layer === this.#currentLayer && this.readOnly === false) {
        layerItem.classList.add('primary');
      }
      let mobileLayerItem = layerItem.cloneNode(true);
      layerList.prepend(layerItem);
      mobileLayerList.prepend(mobileLayerItem);
    });
    if (this.readOnly === false) {
      document.querySelectorAll('#layerList .instant, #mobileLayerList .instant').forEach((item) => {
        item.addEventListener('mousedown', () => {
          item.style.cursor = "grabbing";
        });
        item.addEventListener('mouseup', () => {
          item.style.cursor = "grab";
        });
        item.addEventListener('mouseover', () => {
          item.style.cursor = "grab";
        });
      });
      let deleteCallback = this.onDeleteLayer.bind(this);
      document.querySelectorAll('#layerList .delete, #mobileLayerList .delete').forEach((item) => {
        item.addEventListener('click', deleteCallback);
      });
      let editCallback = this.onEditLayer.bind(this);
      document.querySelectorAll('#layerList .edit, #mobileLayerList .edit').forEach((item) => {
        item.addEventListener('click', editCallback);
      });
      layerList.querySelectorAll('div').forEach((item, index) => {
        item.addEventListener('click', () => {
          if (this.currentLayer !== this.layers[(this.layers.length - 1 - index)]) {
            this.currentLayer = this.layers[(this.layers.length - 1 - index)];
            LayoutController.selectComponent(null);
            this.updateLayerList();
          }
        });
        item.addEventListener('dblclick', editCallback);
      });
      mobileLayerList.querySelectorAll('div').forEach((item, index) => {
        item.addEventListener('click', () => {
          this.currentLayer = this.layers[(this.layers.length - 1 - index)];
          LayoutController.selectComponent(null);
          this.updateLayerList();
        });
      });
    }
    let visibilityCallback = this.onToggleLayerVisibility.bind(this);
    document.querySelectorAll('#layerList .visible, #mobileLayerList .visible').forEach((item) => {
      item.addEventListener('click', visibilityCallback);
    });
  }

  checkBackgroundColorChange() {
    const bgColor = this.config.backgroundColor;
    if (this.app.renderer.background.color.toNumber() !== bgColor) {
      this.app.renderer.background.color.value = bgColor;
      document.body.style.setProperty('--canvas-bg', new Color(bgColor).toHex());
      this.drawGrid();
    }
  }

  /**
   * Draw the grid on the workspace.
   * @param {boolean} [forScreenshot=false] Whether the grid is being drawn for a screenshot
   * @returns 
   */
  drawGrid(forScreenshot = false) {
    let grid = this.grid;
    let subGrid = this.subGrid;
    subGrid.clear();
    grid.clear();

    if (!this.config.gridSettings.enabled) {
      return;
    }

    const originalGridSize = this.config.gridSettings.size; // 1536
    const originalGridDivisions = this.config.gridSettings.divisions;
    let gridSize = originalGridSize * this.workspace.scale.x;
    let gridLeft = 0;
    let gridTop = 0;
    let gridWidth = this.app.screen.width;
    let gridHeight = this.app.screen.height;
    let xOffset = this.workspace.x % gridSize;
    let yOffset = this.workspace.y % gridSize;
    let divisionSize = gridSize / originalGridDivisions;
    if (xOffset > 0) {
      xOffset -= gridSize;
    }
    if (yOffset > 0) {
      yOffset -= gridSize;
    }
    if (forScreenshot) {
      /**
       * @type {Bounds}
       */
      let bounds = this.workspace.getLocalBounds();
      gridLeft = bounds.minX;
      if (gridLeft % originalGridSize !== 0) {
        gridLeft = Math.floor(gridLeft / originalGridSize) * originalGridSize;
      }
      gridLeft *= this.workspace.scale.x;
      gridTop = bounds.minY;
      if (gridTop % originalGridSize !== 0) {
        gridTop = Math.floor(gridTop / originalGridSize) * originalGridSize;
      }
      gridTop *= this.workspace.scale.y;
      xOffset = gridLeft;
      yOffset = gridTop;
      gridWidth = bounds.maxX - gridLeft;
      if (gridWidth % originalGridSize !== 0) {
        gridWidth += originalGridSize - (gridWidth % originalGridSize);
      }
      gridWidth *= this.workspace.scale.x;
      gridHeight = bounds.maxY - gridTop;
      if (gridHeight % originalGridSize !== 0) {
        gridHeight += originalGridSize - (gridHeight % originalGridSize);
      }
      gridHeight *= this.workspace.scale.y;
      subGrid.rect(gridLeft, gridTop, gridWidth, gridHeight);
      subGrid.fill(this.config.backgroundColor);
    }

    /**
     * i + xOffset
     * @type {number}
     */
    let lXO = 0;
    let lYO = 0;
    /**
     * i + xOffset + j * divisionSize
     * @type {number}
     */
    let slXO = 0;
    let slYO = 0;
    for (let i = 0; i < gridWidth + gridSize; i += gridSize) {
      lXO = i + xOffset;
      if (lXO >= gridLeft && lXO <= gridWidth + gridLeft) {
        grid.moveTo(lXO, gridTop);
        grid.lineTo(lXO, gridTop + gridHeight);
      }
      for (let j = 1; j < originalGridDivisions; j++) {
        slXO = lXO + j * divisionSize;
        if (slXO < gridLeft) {
          continue;
        }
        if (slXO > gridWidth + gridLeft) {
          break;
        }
        subGrid.moveTo(slXO, gridTop);
        subGrid.lineTo(slXO, gridTop + gridHeight);
      }
    }
    for (let i = 0; i < gridHeight + gridSize; i += gridSize) {
      lYO = i + yOffset;
      if (lYO >= gridTop && lYO <= gridHeight + gridTop) {
        grid.moveTo(gridLeft, lYO);
        grid.lineTo(gridWidth + gridLeft, lYO);
      }
      for (let j = 1; j < originalGridDivisions; j++) {
        slYO = lYO + j * divisionSize;
        if (slYO < gridTop) {
          continue;
        }
        if (slYO > gridHeight + gridTop) {
          break;
        }
        subGrid.moveTo(gridLeft, slYO);
        subGrid.lineTo(gridLeft + gridWidth, slYO);
      }
    }
    this.grid.stroke({ color: this.config.gridSettings.mainColor, pixelLine: true, width: 1 });
    if (originalGridDivisions > 1) {
      this.subGrid.stroke({ color: this.config.gridSettings.subColor, pixelLine: true, width: 1 });
    }
  }

  /**
   * Hide the file menu.
   */
  hideFileMenu() {
    document.getElementById('buttonMenu')?.blur();
  }

  initWindowEvents() {
    /**
     * 
     * @param {Function} func 
     * @param {number} delay 
     * @returns {Function}
     */
    function debounce(func, delay) {
      let timeoutId;
      return function (...args) {
        clearTimeout(timeoutId);
        timeoutId = setTimeout(() => func.apply(this), delay);
      };
    }

    const DEBOUNCE_DELAY_DEFAULT = 300;
    const DEBOUNCE_DELAY_IOS_CHROME = 500;
    const isIOSChrome = /CriOS/.test(navigator.userAgent);
    const debounceDelay = isIOSChrome ? DEBOUNCE_DELAY_IOS_CHROME : DEBOUNCE_DELAY_DEFAULT;
    const debouncedHandler = debounce(() => {
      // Force PixiJS renderer to resize to match container dimensions
      // This ensures app.screen dimensions are correct before drawing the grid
      // PixiJS's internal resize handling may lag behind the actual container size change
      const container = document.getElementById('canvasContainer');
      if (container) {
        this.app.renderer.resize(container.clientWidth, container.clientHeight);
      }

      this.drawGrid();
      this._positionSelectionToolbar();
    }, debounceDelay);

    const orientationQuery = window.matchMedia('(orientation: portrait)');
    window.addEventListener('resize', debouncedHandler);
    orientationQuery.addEventListener('change', debouncedHandler);

    // Visual Viewport API listener (for iOS Chrome and modern browsers)
    // This helps iOS Chrome handle rotation properly when address bar shows/hides
    if (window.visualViewport) {
      window.visualViewport.addEventListener('resize', debouncedHandler);
    }

    // iOS may suspend the page mid-touch (user switches apps) without firing
    // touchend, leaving stale pointers in the event cache that cause the next
    // single-finger pan to be misread as a pinch. Reset touch state whenever
    // the page is backgrounded.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') {
        LayoutController._clearTouchTracking();
      }
    });
  }

  /**
   * Show the floating selection toolbar.
   */
  _showSelectionToolbar() {
    if (!this.selectionToolbar) return;
    const comp = LayoutController.selectedComponent;
    if (!comp || comp.destroyed) {
      return;
    }

    // In read-only mode, a selected photo gets a dedicated details balloon
    // instead of the regular editing toolbar. Everything else stays hidden.
    if (this.readOnly) {
      if (comp.size === 1 && comp.baseData?.type === DataTypes.PHOTO) {
        this._showPhotoDetailsBalloon(comp);
      }
      return;
    }
    this._hidePhotoDetailsBalloon();

    if (comp.locked || (comp instanceof ComponentGroup && comp.hasLockedComponents())) {
      this.selectionToolbar.classList.add('locked');
    } else {
      this.selectionToolbar.classList.remove('locked');
    }

    if (comp.size === 1 && (comp.baseData.type === DataTypes.TILEABLE || comp.baseData.type === DataTypes.TEXT || comp.baseData.type === DataTypes.SHAPE || comp.baseData.type === DataTypes.PHOTO || (comp.baseData.type === DataTypes.BASEPLATE && comp.baseData.alias === "baseplate") || comp.baseData.onbp !== undefined)) {
      this.selectionToolbar.classList.add('editable');
    } else {
      this.selectionToolbar.classList.remove('editable');
    }
    if (comp.canRotate()) {
      this.selectionToolbar.classList.add('rotatable');
    } else {
      this.selectionToolbar.classList.remove('rotatable');
    }
    if (comp.size === 1 && typeof comp.canFlip === 'function' && comp.canFlip()) {
      this.selectionToolbar.classList.add('flippable');
    } else {
      this.selectionToolbar.classList.remove('flippable');
    }
    if (comp instanceof ComponentGroup) {
      if (comp.isTemporary) {
        this.selectionToolbar.classList.add('ungrouped');
        this.selectionToolbar.classList.remove('grouped');
      } else {
        this.selectionToolbar.classList.add('grouped');
        this.selectionToolbar.classList.remove('ungrouped');
      }
    } else {
      this.selectionToolbar.classList.remove('grouped');
      this.selectionToolbar.classList.remove('ungrouped');
    }
    this.selectionToolbar.classList.remove('hidden');
  }

  /**
   * Hide the floating selection toolbar.
   */
  _hideSelectionToolbar() {
    if (this.selectionToolbar) {
      this.selectionToolbar.classList.add('hidden');
    }
    this._hidePhotoDetailsBalloon();
  }

  /**
   * Show the read-only photo details balloon for the given photo component.
   * @param {Component} comp The photo component.
   */
  _showPhotoDetailsBalloon(comp) {
    if (!this.photoDetailsBalloon) return;
    if (this.photoDetailsTitle) {
      this.photoDetailsTitle.textContent = comp.text ?? '';
    }
    if (this.photoDetailsImg) {
      this.photoDetailsImg.src = comp.url ?? '';
    }
    this.photoDetailsBalloon.classList.remove('hidden');
    if (this.photoDetailsImg && comp.url && !this.photoDetailsImg.complete) {
      this.photoDetailsImg.addEventListener('load', () => {
        this._positionPhotoDetailsBalloon(comp);
      }, { once: true });
    }
  }

  /**
   * Hide the read-only photo details balloon.
   */
  _hidePhotoDetailsBalloon() {
    if (!this.photoDetailsBalloon) return;
    this.photoDetailsBalloon.classList.add('hidden');
    if (this.photoDetailsImg) {
      this.photoDetailsImg.removeAttribute('src');
    }
  }

  /**
   * Position the selection toolbar above or below the selected component, in viewport pixels.
   */
  _positionSelectionToolbar() {
    if (!this.selectionToolbar) return;
    const comp = LayoutController.selectedComponent;
    if (!comp || comp.destroyed) {
      this._hideSelectionToolbar();
      return;
    }
    // When the photo balloon is showing instead of the toolbar, position it.
    if (this.readOnly) {
      if (comp.size === 1 && comp.baseData?.type === DataTypes.PHOTO) {
        this._positionPhotoDetailsBalloon(comp);
      }
      return;
    }
    this.selectionToolMenu.classList.remove('left', 'top');
    // Get component global bounds (axis-aligned, includes rotation/scale)
    const gb = comp.getBounds();
    const screenTop = Math.round(gb.minY);
    const screenBottom = Math.round(gb.maxY);
    const compCenterX = Math.round(comp.getGlobalPosition().x);
    // Measure toolbar
    const tbRect = this.selectionToolbar.getBoundingClientRect();
    const menuRect = this.selectionToolMenu.getBoundingClientRect();
    const gap = 8;
    let left = Math.round(compCenterX - tbRect.width / 2);
    let top = screenTop - tbRect.height - gap;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (left + tbRect.width > vw - 8) left = vw - tbRect.width - 8;
    if (left < 8) left = 8;
    if (top < 8) {
      top = screenBottom + gap;
      if (top + tbRect.height > vh - 8) {
        top = Math.max(8, Math.min(vh - tbRect.height - 8, top));
      }
    }
    this.selectionToolbar.style.left = `${left}px`;
    this.selectionToolbar.style.top = `${top}px`;
    if (vw > 800) {
      if (left + tbRect.width + menuRect.width > vw) {
        this.selectionToolMenu.classList.add('left');
      }
      if (top + tbRect.height + menuRect.height > vh - 32) {
        this.selectionToolMenu.classList.add('top');
      }
    }
  }

  /**
   * Position the photo details balloon above or below the selected photo
   * component, kept within the viewport.
   * @param {Component} comp The selected photo component.
   */
  _positionPhotoDetailsBalloon(comp) {
    if (!this.photoDetailsBalloon) return;
    if (this.photoDetailsBalloon.classList.contains('hidden')) return;
    const gb = comp.getBounds();
    const screenTop = Math.round(gb.minY);
    const screenBottom = Math.round(gb.maxY);
    const compCenterX = Math.round(comp.getGlobalPosition().x);
    const tbRect = this.photoDetailsBalloon.getBoundingClientRect();
    const gap = 8;
    let left = Math.round(compCenterX - tbRect.width / 2);
    let top = screenTop - tbRect.height - gap;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    if (left + tbRect.width > vw - 8) left = vw - tbRect.width - 8;
    if (left < 8) left = 8;
    if (top < 8) {
      top = screenBottom + gap;
      if (top + tbRect.height > vh - 8) {
        top = Math.max(8, Math.min(vh - tbRect.height - 8, top));
      }
    }
    this.photoDetailsBalloon.style.left = `${left}px`;
    this.photoDetailsBalloon.style.top = `${top}px`;
  }

  _drawSelectBox(currentPosition) {
    this.selectBox.clear();
    if (!LayoutController.isSelecting) return;
    const { x, y } = this.panOffset;
    const width = currentPosition.x - x;
    const height = currentPosition.y - y;
    
    // Calculate top-left corner and absolute dimensions
    const left = width < 0 ? currentPosition.x : x;
    const top = height < 0 ? currentPosition.y : y;
    const absWidth = Math.abs(width);
    const absHeight = Math.abs(height);
    
    this.selectBox.rect(left, top, absWidth, absHeight);
    this.selectBox.stroke({width: 2, color: 0x000000, alpha: 1});
  }
}
