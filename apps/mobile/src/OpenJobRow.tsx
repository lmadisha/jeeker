import { fontFamily, space, type } from '@jeeker/design-tokens';
import { browseDistance, en, jobReasonText } from '@jeeker/i18n';
import { formatJobStart, formatMoney, type OpenJobCard, type RecommendedJobCard } from '@jeeker/shared';
import { Link } from 'expo-router';
import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Body, useTheme } from './signin/ui';

export function OpenJobListSeparator() {
  return <View style={{ height: space[4] }} />;
}

export const OpenJobRow = memo(function OpenJobRow({ job }: { job: OpenJobCard | RecommendedJobCard }) {
  const { colours } = useTheme();
  return (
    <Link href={{ pathname: '/browse/[id]', params: { id: job.id } }} asChild>
      <Pressable accessibilityRole="link" style={{ minHeight: space[16], gap: space[1], paddingBottom: space[3], borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colours.borderStrong }}>
        <Text accessibilityRole="header" style={{ ...type.label, fontFamily: fontFamily.text, color: colours.text }}>{job.title}</Text>
        <Body>{job.category_name}</Body>
        <Body>{formatJobStart(job.starts_at)}</Body>
        <Body>{formatMoney(job.price_cents, job.currency)}</Body>
        <Body>{browseDistance(job.distance_m)}</Body>
        {'reason' in job && <Body>{jobReasonText(job.reason)}</Body>}
        {job.urgent && <Body>{en.browseJobs.urgent}</Body>}
      </Pressable>
    </Link>
  );
});
