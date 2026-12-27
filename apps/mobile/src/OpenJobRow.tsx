import { fontFamily, size, space, type } from '@jeeker/design-tokens';
import { browseDistance, en, jobReasonText } from '@jeeker/i18n';
import { formatJobStart, formatMoney, type OpenJobCard, type RecommendedJobCard } from '@jeeker/shared';
import { Link } from 'expo-router';
import { memo } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import { Body, useTheme } from './signin/ui';

const t = en.browseJobs;

export function OpenJobListSeparator() {
  return <View style={{ height: space[4] }} />;
}

export const OpenJobRow = memo(function OpenJobRow({ job }: { job: OpenJobCard | RecommendedJobCard }) {
  const { colours } = useTheme();
  const missing = 'reason' in job ? (job.requirements ?? []).filter(({ status }) => status !== 'approved') : [];
  const divider = { borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colours.borderStrong };
  const jobLink = (
    <Link href={{ pathname: '/browse/[id]', params: { id: job.id } }} asChild>
      <Pressable accessibilityRole="link" style={{
        minHeight: space[16], gap: space[1], paddingBottom: space[3], ...(missing.length ? {} : divider),
      }}>
        <Text accessibilityRole="header" style={{ ...type.label, fontFamily: fontFamily.text, color: colours.text }}>{job.title}</Text>
        <Body>{job.category_name}</Body>
        <Body>{formatJobStart(job.starts_at)}</Body>
        <Body>{formatMoney(job.price_cents, job.currency)}</Body>
        <Body>{browseDistance(job.distance_m)}</Body>
        {'reason' in job && <Body>{jobReasonText(job.reason)}</Body>}
        {job.urgent && <Body>{t.urgent}</Body>}
        {missing.map(({ id, name, status }) => (
          <Body key={id}>{t.requirementStatus.replace('{status}', status === 'pending' ? t.requirementPending : t.requirementNeeded).replace('{name}', () => name)}</Body>
        ))}
      </Pressable>
    </Link>
  );
  if (!missing.length) return jobLink;
  return (
    <View style={divider}>
      {jobLink}
      <Link href="/certificates" asChild>
        <Pressable accessibilityRole="link" style={{ minHeight: size.touchMin, justifyContent: 'center' }}>
          <Text style={{ ...type.button, color: colours.link }}>{t.manageCertificates}</Text>
        </Pressable>
      </Link>
    </View>
  );
});
