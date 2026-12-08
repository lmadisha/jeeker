import { dark, fontFamily, light, radius, size, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';

export default function Home() {
  return (
    <main style={{ padding: size.screenMargin }}>
      <h1
        style={{
          ...type.title1,
          fontFamily: fontFamily.displayWeb,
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
    </main>
  );
}
