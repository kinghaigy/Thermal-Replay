import './style.css';
import { mountList } from './ui/listView';
import { mountMap } from './ui/mapView';
import { mountSettings } from './ui/settingsView';
import { mountDropzone, mountTopbar, setView } from './ui/shell';
import { initState, selectPreset, app } from './ui/state';
import { mountTransport } from './ui/transport';
import type { View } from './ui/state';

const el = (id: string) => document.getElementById(id)!;
mountTopbar(el('topbar'));
mountDropzone(el('dropzone'));
mountList(el('view-list'));
mountMap(el('view-map'));
mountSettings(el('view-settings'));
mountTransport(el('transport'));

const hash = location.hash.slice(1) as View;
selectPreset(app.activeId);
setView(['list', 'map', 'settings'].includes(hash) ? hash : 'list');
void initState();
