import { fontFamily, space, type } from '@jeeker/design-tokens';
import { browseDistance, en } from '@jeeker/i18n';
import { formatJobStart, formatMoney, type OpenJob } from '@jeeker/shared';
import { Link } from 'expo-router';
import { Pressable, StyleSheet, Text } from 'react-native';

import { Body, useTheme } from './signin/ui';

export function OpenJobRow({ job }: { job: OpenJob }) {
  const { colours } = useTheme();
  return (
    <Link href={{ pathname: '/browse/[id]', params: { id: job.id } }} asChild>
      <Pressable accessibilityRole="link" style={{ minHeight: space[16], gap: space[1], paddingBottom: space[3], borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colours.borderStrong }}>
        <Text accessibilityRole="header" style={{ ...type.label, fontFamily: fontFamily.text, color: colours.text }}>{job.title}</Text>
        <Body>{job.category_name}</Body>
        <Body>{formatJobStart(job.starts_at)}</Body>
        <Body>{formatMoney(job.price_cents, job.currency)}</Body>
        <Body>{browseDistance(job.distance_m)}</Body>
        {job.urgent && <Body>{en.browseJobs.urgent}</Body>}
      </Pressable>
    </Link>
  );
}
