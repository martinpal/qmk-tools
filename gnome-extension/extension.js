import GLib from 'gi://GLib';
import Gio from 'gi://Gio';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';

// D-Bus interface XML
const QMKLayerInterface = `
<node>
  <interface name="com.qmk.LayerIndicator">
    <method name="SetLayer">
      <arg type="s" direction="in" name="keyboardId"/>
      <arg type="s" direction="in" name="layerName"/>
      <arg type="s" direction="in" name="layerColor"/>
    </method>
    <method name="GetLayer">
      <arg type="s" direction="in" name="keyboardId"/>
      <arg type="s" direction="out" name="layerName"/>
      <arg type="s" direction="out" name="layerColor"/>
    </method>
  </interface>
</node>`;

// One top-bar label per keyboardId - each overlay instance (one per
// physical keyboard) calls SetLayer with its own id, so two keyboards
// can show their layer at once instead of overwriting a single label.
class KeyboardIndicator {
    constructor(keyboardId, insertIndex) {
        this.keyboardId = keyboardId;
        this.layerName = 'Base';
        this.layerColor = '#787878';  // Default gray

        this.button = new St.Button({
            style_class: 'panel-button',
            reactive: false,
            can_focus: false,
            track_hover: false,
            y_align: Clutter.ActorAlign.CENTER,
        });

        this.label = new St.Label({
            text: this.layerName,
            y_align: Clutter.ActorAlign.CENTER,
            style: 'font-weight: bold;',
        });

        this.button.set_child(this.label);
        this._updateStyle();

        Main.panel._leftBox.insert_child_at_index(this.button, insertIndex);
    }

    _updateStyle() {
        const style = `
            background-color: ${this.layerColor};
            color: black;
            padding: 0 12px;
            border-radius: 12px;
            margin: 2px 4px;
            font-weight: bold;
            text-shadow: 1px 1px 2px rgba(255, 255, 255, 0.3);
            min-width: 80px;
            max-width: 80px;
            text-align: center;
        `;
        this.button.set_style(style);
    }

    setLayer(layerName, layerColor) {
        this.layerName = layerName;
        this.layerColor = layerColor;
        this.label.set_text(layerName);
        this._updateStyle();
    }

    destroy() {
        if (this.button) {
            this.button.destroy();
            this.button = null;
        }
    }
}

class QMKLayerIndicator {
    constructor() {
        // keyboardId -> KeyboardIndicator, created lazily on first SetLayer
        this._indicators = new Map();
        this._nextInsertIndex = 1;  // after the workspace indicator, left-to-right as ids appear

        this._setupDBus();
    }

    _setupDBus() {
        try {
            const ifaceXml = Gio.DBusNodeInfo.new_for_xml(QMKLayerInterface).interfaces[0];

            this._dbusImpl = Gio.DBusExportedObject.wrapJSObject(ifaceXml, this);
            this._dbusImpl.export(Gio.DBus.session, '/com/qmk/LayerIndicator');

            Gio.DBus.session.own_name(
                'com.qmk.LayerIndicator',
                Gio.BusNameOwnerFlags.NONE,
                null,
                null
            );
        } catch (e) {
            // Silently fail - extension still works without D-Bus
        }
    }

    _getOrCreateIndicator(keyboardId) {
        let indicator = this._indicators.get(keyboardId);
        if (!indicator) {
            indicator = new KeyboardIndicator(keyboardId, this._nextInsertIndex);
            this._nextInsertIndex += 1;
            this._indicators.set(keyboardId, indicator);
        }
        return indicator;
    }

    // D-Bus method: SetLayer
    SetLayer(keyboardId, layerName, layerColor) {
        this._getOrCreateIndicator(keyboardId).setLayer(layerName, layerColor);
    }

    // D-Bus method: GetLayer
    GetLayer(keyboardId) {
        const indicator = this._indicators.get(keyboardId);
        if (!indicator) {
            return ['', ''];
        }
        return [indicator.layerName, indicator.layerColor];
    }

    destroy() {
        if (this._dbusImpl) {
            this._dbusImpl.unexport();
            this._dbusImpl = null;
        }

        for (const indicator of this._indicators.values()) {
            indicator.destroy();
        }
        this._indicators.clear();
    }
}

export default class QMKLayerIndicatorExtension extends Extension {
    enable() {
        this._indicator = new QMKLayerIndicator();
    }

    disable() {
        if (this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }
    }
}
