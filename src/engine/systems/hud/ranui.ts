/**
 * ranui for the menu layer: dark theme and r-button (tokens and Geist font are wired in src/styles.css).
 * Only the button is imported; tabs, toggles, sliders, and segmented controls stay custom (r-tabs shadow DOM breaks panel focus loops), so the HUD does not use ranui for those.
 */
import 'ranui/button';
import { setTheme } from 'ranui/theme';

setTheme('dark');
