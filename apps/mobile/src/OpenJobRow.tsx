import { fontFamily, size, space, type } from '@jeeker/design-tokens';
import { en, jobReasonText, jobRowDetails } from '@jeeker/i18n';
import { formatMoney, jobStartLabel, type OpenJobCard, type RecommendedJobCard } from '@jeeker/shared';
import { Link } from 'expo-router';
import { memo } from 'react';
import { Pressable, Text, View, useWindowDimensions } from 'react-native';

import Icon from './Icon';
import { useTheme } from './signin/ui';

const t = en.browseJobs;

/** A job's title and price: the head of a row and of Apply. */
export function JobHeading({ job }: { job: Pick<OpenJobCard, 'title' | 'price_cents' | 'currency'> }) {
  const { colours } = useTheme();
  const { fontScale } = useWindowDimensions();
  // The price goes below a title that would get less than seven times its font size, and always from 1.5 times
  // the normal text size. Not with `flexBasis`: React Native sets that to 0 for the only flexible child of a row.
  const minWidth = fontScale < 1.5 ? type.title3.fontSize * 7 * fontScale : '100%';
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'baseline', columnGap: space[4], rowGap: space[1] }}>
      <Text accessibilityRole="header" style={{ ...type.title3, color: colours.text, flex: 1, minWidth }}>{job.title}</Text>
      <Text style={{ ...type.title3, fontFamily: fontFamily.displayBold, fontWeight: '700', fontVariant: ['tabular-nums'], color: colours.text }}>
        {formatMoney(job.price_cents, job.currency)}
      </Text>
    </View>
  );
}

export const OpenJobRow = memo(function OpenJobRow({ job }: { job: OpenJobCard | RecommendedJobCard }) {
  const { colours } = useTheme();
  const { fontScale } = useWindowDimensions();
  const missing = 'reason' in job ? (job.requirements ?? []).filter(({ status }) => status !== 'approved') : [];
  const divider = { borderBottomWidth: 1, borderColor: colours.border };
  const line = { ...type.body, color: colours.textSecondary };
  const jobLink = (
    <Link href={{ pathname: '/browse/[id]', params: { id: job.id } }} asChild>
      <Pressable accessibilityRole="link" style={{
        minHeight: space[16], justifyContent: 'center', gap: space[1], paddingVertical: space[4], paddingHorizontal: space[5],
        ...(missing.length ? {} : divider),
      }}>
        <JobHeading job={job} />
        <Text style={line}>{jobRowDetails({
          start: jobStartLabel(job.starts_at), metres: job.distance_m, area: job.area, urgent: job.urgent,
        })}</Text>
        {'reason' in job ? (
          <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space[3] / 2 }}>
            {job.reason.source === 'ai' && (
              <View style={{ marginTop: (type.body.lineHeight - space[4]) / 2 }}>
                <Icon name="spark" size={space[4]} colour={colours.link} />
              </View>
            )}
            {/* One line, unless the phone's text is enlarged: then nothing may be cut off. */}
            <Text numberOfLines={fontScale > 1 ? undefined : 1} style={{ ...line, flexShrink: 1 }}>{jobReasonText(job.reason)}</Text>
          </View>
        ) : <Text style={line}>{job.category_name}</Text>}
        {missing.map(({ id, name, status }) => (
          <Text key={id} style={line}>{t.requirementStatus.replace('{status}', status === 'pending' ? t.requirementPending : t.requirementNeeded).replace('{name}', () => name)}</Text>
        ))}
      </Pressable>
    </Link>
  );
  if (!missing.length) return jobLink;
  return (
    <View style={divider}>
      {jobLink}
      <Link href="/certificates" asChild>
        <Pressable accessibilityRole="link" style={{ minHeight: size.touchMin, justifyContent: 'center', paddingHorizontal: size.screenMargin }}>
          <Text style={{ ...type.button, color: colours.link }}>{t.manageCertificates}</Text>
        </Pressable>
      </Link>
    </View>
  );
});
