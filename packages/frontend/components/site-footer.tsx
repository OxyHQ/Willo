import React from 'react';
import { View } from 'react-native';
import { Link } from 'expo-router';
import { Label } from '@willo.sh/ui';
import { useTranslation } from 'react-i18next';
import { MENTION_URL, OXY_URL } from '../data/site-links';

/**
 * The two links willo.sh's prerendered home page (`seo.ts`) carries, kept once
 * the app mounts and replaces that markup. Plain anchors on the web, with no
 * `rel` set; the system browser opens them on native.
 */
export function SiteFooter() {
  const { t } = useTranslation();
  return (
    <View className="mt-10 flex-row items-center justify-center gap-5">
      <Link href={MENTION_URL} asChild>
        <Label className="text-[13px] leading-[18px] text-muted-foreground underline">
          {t('footer.mention')}
        </Label>
      </Link>
      <Link href={OXY_URL} asChild>
        <Label className="text-[13px] leading-[18px] text-muted-foreground underline">
          {t('footer.builtByOxy')}
        </Label>
      </Link>
    </View>
  );
}
