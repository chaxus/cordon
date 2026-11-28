/**
 * 菜单层用到的 ranui：深色主题和 r-button（token 与 Geist 字体在 src/styles.css 里引入）。
 * 只引入按钮；标签页、开关、滑条、分段选择还用自己的（r-tabs 的影子 DOM 会打断面板的焦点循环），HUD 不用 ranui。
 */
import 'ranui/button';
import { setTheme } from 'ranui/theme';

setTheme('dark');
