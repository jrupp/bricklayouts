/*!
 * Copyright (c) 2026 BrickLayouts. All rights reserved.
 */

/**
 * AccountMenuController - Handles the account menu UI component
 * This class is PUBLIC and accessible to all users for showing Login/Sign up options
 * to unauthenticated users and Profile/Logout options to authenticated users.
 */

import { AuthenticationManager } from './authenticationController.js';
import { LayoutController } from './layoutController.js';

/**
 * Cached AuthenticationModal module
 * @type {Object|null}
 */
let authModalModule = null;

/**
 * Singleton instance
 * @type {AccountMenuController|null}
 */
let instance = null;

class AccountMenuController {
  /**
   * Creates and initializes the singleton instance.
   * @param {AuthenticationManager} authManager - The AuthenticationManager instance
   * @returns {AccountMenuController} The singleton instance
   */
  static initialize(authManager) {
    if (!instance) {
      instance = new AccountMenuController(authManager);
    }
    return instance;
  }

  /**
   * Gets the singleton instance of AccountMenuController.
   * @returns {AccountMenuController} The singleton instance
   */
  static getInstance() {
    if (!instance) {
      throw new Error('AccountMenuController not initialized. Call initialize() first.');
    }
    return instance;
  }

  /**
   * Resets the singleton instance. For testing only.
   */
  static resetInstance() {
    instance = null;
  }

  /**
   * @param {AuthenticationManager} authManager
   */
  constructor(authManager) {
    /** @type {AuthenticationManager} */
    this.authManager = authManager;
    this.menuElement = null;
    this.buttonElement = null;
    this.profileModalModule = null; // Cached module import
    this.init();
  }

  /**
   * Initialize the account menu UI
   */
  init() {
    this.createMenuButton();
    this.createDropdownMenu();
    this.updateMenuState();
  }

  /**
   * Create the account_circle button in the top-right corner
   */
  createMenuButton() {
    const accountContainer = document.getElementById('accountMenu-container');
    if (!accountContainer) {
      console.error('accountMenu-container not found');
      return;
    }

    this.buttonElement = document.createElement('button');
    this.buttonElement.id = 'accountMenuButton';
    this.buttonElement.className = 'background border circle large no-margin small-elevate';
    this.buttonElement.title = 'Account';
    this.buttonElement.innerHTML = '<i class="extra">account_circle</i>';

    accountContainer.appendChild(this.buttonElement);
  }

  /**
   * Create the dropdown menu with appropriate options
   */
  createDropdownMenu() {
    this.menuElement = document.createElement('menu');
    this.menuElement.id = 'accountDropdownMenu';
    this.menuElement.className = 'no-wrap extra-text left';

    this.updateMenuItems();

    if (this.buttonElement) {
      this.buttonElement.appendChild(this.menuElement);
    }
  }

  /**
   * Update menu items based on authentication state
   */
  updateMenuItems() {
    if (!this.menuElement) {
      return;
    }
    let currentDarkMode = document.documentElement.dataset.darkMode;
    let darkModeItem = `
        <li id="menuDarkMode" title="Toggle dark mode">
          <i>dark_mode</i>Dark Mode
          <label class="switch icon" style="pointer-events: none;">
            <input type="checkbox" id="darkModeToggle" ${currentDarkMode === 'true' ? 'checked' : ''}>
            <span><i>close</i><i>done</i></span>
          </label>
        </li>
    `;

    this.menuElement.innerHTML = '';

    if (this.authManager && this.authManager.isAuthenticated) {
      this.menuElement.innerHTML = `
        <li id="menuProfile" title="View and edit your profile" data-ui="#accountDropdownMenu">
          <i>person</i>Profile
        </li>
        ${darkModeItem}
        <hr>
        <li id="menuLogout" title="Sign out of your account" data-ui="#accountDropdownMenu">
          <i>logout</i>
          <div>Logout</div>
        </li>
      `;
    } else {
      this.menuElement.innerHTML = `
        <li id="menuLogin" title="Sign in to your account" data-ui="#accountDropdownMenu">
          <i>login</i>
          Login
        </li>
        <li id="menuSignup" title="Create a new account" data-ui="#accountDropdownMenu">
          <i>person_add</i>
          <div>Sign up</div>
        </li>
        <hr>
        ${darkModeItem}
      `;
    }

    this.attachMenuItemListeners();
  }

  /**
   * Attach event listeners to menu items
   */
  attachMenuItemListeners() {
    const loginItem = document.getElementById('menuLogin');
    const signupItem = document.getElementById('menuSignup');
    const profileItem = document.getElementById('menuProfile');
    const logoutItem = document.getElementById('menuLogout');
    const darkModeItem = document.getElementById('menuDarkMode');

    if (loginItem) {
      loginItem.addEventListener('click', () => this.handleLogin());
    }

    if (signupItem) {
      signupItem.addEventListener('click', () => this.handleSignup());
    }

    if (profileItem) {
      profileItem.addEventListener('click', () => this.handleProfile());
    }

    if (logoutItem) {
      logoutItem.addEventListener('click', () => this.handleLogout());
    }

    if (darkModeItem) {
      darkModeItem.addEventListener('click', () => this.handleDarkModeToggle());
    }
  }

  /**
   * Close the dropdown menu
   */
  closeMenu() {
    this.menuElement?.blur();
  }

  /**
   * Lazily loads and caches the AuthenticationModal module
   * @private
   * @returns {Promise<module>} The AuthenticationModal module
   */
  async _getAuthModalModule() {
    if (!authModalModule) {
      authModalModule = await import('../public-cloud/authenticationModal.js');
    }
    return authModalModule;
  }

  /**
   * Gets the AuthenticationModal singleton instance
   * @private
   * @returns {Promise<AuthenticationModal>} The AuthenticationModal instance
   */
  async _getAuthModal() {
    const module = await this._getAuthModalModule();
    return module.AuthenticationModal.getInstance(this.authManager);
  }

  /**
   * Handle dark mode toggle - update data attribute, localStorage, and checkbox state
   */
  async handleDarkModeToggle() {
    const dark = document.documentElement.dataset.darkMode = (document.documentElement.dataset.darkMode === 'false');
    localStorage.setItem('theme', dark ? 'dark' : 'light');
    const darkToggleInput = document.getElementById('darkModeToggle');
    if (darkToggleInput) {
      darkToggleInput.checked = dark;
    }
  }

  /**
   * Performs post-login UI state updates: menu state, cloud features, and menu visibility.
   * Called after successful authentication from any flow.
   */
  async handlePostLoginUpdates() {
    this.updateMenuState();
    await this._loadPrivateCloudFeaturesIfNeeded();
    this._loadCloudMocs();
    await this._updateCloudMenuVisibility();
  }

  /**
   * Loads the user's cloud MOCs into the component browser. Available to every
   * signed-in user, subscription or not, and fire-and-forget so it never delays
   * the post-login UI updates.
   * @private
   */
  _loadCloudMocs() {
    if (!this.authManager?.isAuthenticated) {
      return;
    }
    try {
      LayoutController.getInstance()?.loadCloudMocs();
    } catch (error) {
      console.error('Failed to load cloud MOCs:', error);
    }
  }

  /**
   * Handle Login click - show authentication modal
   */
  async handleLogin() {
    this.closeMenu();
    try {
      const modal = await this._getAuthModal();
      modal.show('login', async () => {
        const needsEmailVerification = await this.authManager.needsEmailVerification();
        if (needsEmailVerification) {
          // Failed to verify email even after forced to
          await this.authManager.signOut();
          this.authManager.clearCloudFeatures();
        }
        await this.handlePostLoginUpdates();
      });
    } catch (error) {
      console.error('Failed to load authentication modal:', error);
    }
  }

  /**
   * Handle Sign up click - show registration modal
   */
  async handleSignup() {
    this.closeMenu();
    try {
      const modal = await this._getAuthModal();
      modal.show('signup', async () => {
        await this.handlePostLoginUpdates();
      });
    } catch (error) {
      console.error('Failed to load authentication modal:', error);
    }
  }

  /**
   * Loads private cloud features if user is authenticated with cloud access
   * @private
   */
  async _loadPrivateCloudFeaturesIfNeeded() {
    if (this.authManager && this.authManager.isAuthenticated && this.authManager.hasCloudAccess) {
      try {
        await this.authManager.loadPrivateCloudFeatures();
      } catch (error) {
        console.error('Failed to load private cloud features:', error);
      }
    }
  }

  /**
   * Handle Profile click - dynamically import and open ProfileModal
   */
  async handleProfile() {
    this.closeMenu();
    try {
      // Lazy load and cache the module
      if (!this.profileModalModule) {
        this.profileModalModule = await import('../cloud/profileModal.js');
      }
      const { ProfileModal } = this.profileModalModule;
      const modal = ProfileModal.getInstance(this.authManager);
      modal.show();
      modal.onLogout = async () => {
        await this._logoutCleanup();
      };
    } catch (error) {
      console.error('Failed to load profile modal:', error);
    }
  }

  /**
   * Handle Logout click - sign out without page reload
   */
  async handleLogout() {
    this.closeMenu();
    try {
      // Signing out here would leave the layout set aside by the editor to be
      // restored without the user's cloud MOCs.
      const layoutController = LayoutController.getInstance();
      if (await layoutController?.refuseInEditorMode('You must exit the Editor to sign out.')) {
        return;
      }
      if (this.authManager) {
        await this.authManager.signOut();
        this.authManager.clearCloudFeatures();
        await this._logoutCleanup();
      }
    } catch (error) {
      console.error('Failed to sign out:', error);
    }
  }

  async _logoutCleanup() {
    const layoutController = LayoutController.getInstance();
    if (layoutController) {
      if (layoutController.isCloudLayout()) {
        layoutController.reset();
      }
      // After the reset, so MOCs freed by it are no longer counted as in use.
      layoutController.disableCloudFeatures();
    }
    this.updateMenuState();
    await this._updateCloudMenuVisibility();
  }

  /**
   * Updates cloud menu visibility in the layout controller
   * @private
   */
  async _updateCloudMenuVisibility() {
    try {
      const layoutController = LayoutController.getInstance();
      if (layoutController) {
        await layoutController.updateCloudMenuVisibility();
      }
    } catch (error) {
      console.error('Failed to update cloud menu visibility:', error);
    }
  }

  /**
   * Update menu state based on current authentication status
   */
  updateMenuState() {
    this.updateMenuItems();
    this.updateButtonAppearance();
  }

  /**
   * Update button appearance based on authentication state
   */
  updateButtonAppearance() {
    if (!this.buttonElement) {
      return;
    }

    const icon = this.buttonElement.querySelector('i');
    if (icon) {
      if (this.authManager && this.authManager.isAuthenticated) {
        this.authManager.getUserName().then((name) => {
          this.buttonElement.title = name;
        }).catch(() => {
          this.buttonElement.title = 'Logged in';
        });
        icon.classList.add('fill');
      } else {
        this.buttonElement.title = 'Account';
        icon.classList.remove('fill');
      }
    }
  }
}

export { AccountMenuController };

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { AccountMenuController };
}
