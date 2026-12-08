import { dark, fontFamily, light, radius, size, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import { createRoot } from 'react-dom/client';

const root = document.getElementById('root');
if (!root) {
  throw new Error('Missing root element');
}

document.title = en.appName;
document.documentElement.style.colorScheme = 'light dark';
document.documentElement.style.backgroundColor = `light-dark(${light.canvas}, ${dark.canvas})`;
document.body.style.margin = 'unset';

createRoot(root).render(
  <main style={{ padding: size.screenMargin }}>
    <h1
      style={{
        ...type.title1,
        fontFamily: fontFamily.textWeb,
        lineHeight: `${type.title1.lineHeight}px`,
        color: `light-dark(${light.text}, ${dark.text})`,
        backgroundColor: `light-dark(${light.surface}, ${dark.surface})`,
        margin: 'unset',
        padding: space[4],
        borderRadius: radius.md,
      }}
    >
      {en.appName}
    </h1>
  </main>,
);
