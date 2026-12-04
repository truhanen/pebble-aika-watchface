// SPDX-License-Identifier: GPL-3.0-only
// Copyright (c) 2026 Tuukka Ruhanen

/* Hidden Clay component holding the plugin catalogue JSON (plugins_catalog.ts, baked into
   clay-settings by PKJS seedPluginCatalog at showConfiguration). Renders nothing;
   config_widget_list (the picker dialog) reads it via clayConfig.getItemByMessageKey('PluginCatalog').
   Serialized via toSource() -> keep self-contained. */

const pluginCatalogComponent = {
  name: 'pluginCatalog',
  template: '<div style="display:none"></div>',
  // Page-wide spacing fixes (this component is on every config page, so its style always loads):
  // Clay insets radio / checkbox options a further 0.375rem on each side; the options line up with every
  // other item's 0.75rem section inset instead (selectors one class stronger than Clay's own).
  style:
    '.section>.component.component-radio,.section>.component.component-checkbox{padding-right:.75rem}' +
    '.section .component-radio .radio-group label,.section .component-checkbox .checkbox-group label{padding-left:0;padding-right:0}' +
    // The hand size sliders (the page's only sliders) form one compact group under their note: no
    // separator lines between them, less space around each label and track.
    '.section>.component-slider+.component-slider:after,.section>.component-text+.component-slider:after,.section>.component-select+.component-text:after{display:none!important}' +
    '.section>.component-select+.component-text{margin-top:-.4rem!important}' +
    '.section .component-slider .label-container{padding-bottom:.2rem}' +
    '.section>.component-slider{padding-bottom:.2rem}' +
    '.section>.component-text+.component-slider{margin-top:-.4rem!important}' +
    '.hand-note{font-size:.9rem;line-height:1.4rem;color:#a4a4a4}',
  manipulator: {
    get: function(this: any): any { return this._v === undefined ? '' : this._v; },
    set: function(this: any, value: any) {
      let v: any = value;
      if (v && typeof v === 'object' && v.value !== undefined) { v = v.value; }
      this._v = v;
      return this;
    },
  },
  defaults: {},
};

export = pluginCatalogComponent;
