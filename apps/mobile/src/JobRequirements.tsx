import { size, space, type } from '@jeeker/design-tokens';
import { en } from '@jeeker/i18n';
import type { JobRequirement } from '@jeeker/shared';
import { Link } from 'expo-router';
import { Pressable, Text, View } from 'react-native';

import { Body, useTheme } from './signin/ui';

const t = en.browseJobs;
const label = { approved: t.requirementApproved, pending: t.requirementPending, needed: t.requirementNeeded };

/** W-04 and W-05: what the category needs and where the worker stands. Nothing renders when it needs nothing. */
export function JobRequirements({ requirements }: { requirements: JobRequirement[] }) {
  const { colours } = useTheme();
  if (requirements.length === 0) return null;
  return (
    <View style={{ gap: space[2] }}>
      <Text accessibilityRole="header" style={{ ...type.title2, color: colours.text }}>{t.requirementsTitle}</Text>
      {requirements.map(({ id, name, status }) => (
        <Body key={id}>{t.requirementStatus.replace('{name}', () => name).replace('{status}', label[status])}</Body>
      ))}
      <Link href="/certificates" asChild>
        <Pressable accessibilityRole="link" style={{ minHeight: size.touchMin, justifyContent: 'center' }}>
          <Text style={{ ...type.button, color: colours.link }}>{t.manageCertificates}</Text>
        </Pressable>
      </Link>
    </View>
  );
}
