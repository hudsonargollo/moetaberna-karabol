// Not `import 'expo/AppEntry'` — that file's own `../../App` import resolves
// relative to the hoisted node_modules/expo location in this npm-workspaces
// monorepo, not to this app, so it can't find our App.tsx.
// Installs the loader that lets `import()` fetch a split chunk on the web (the avatar builder).
import '@expo/metro-runtime';
import { Platform } from 'react-native';
import registerRootComponent from 'expo/build/launch/registerRootComponent';
import App from './App';
import { installWebStyles } from './src/lib/webStyles';

if (Platform.OS === 'web') installWebStyles();

registerRootComponent(App);
