import { router } from 'expo-router';
import { View } from 'react-native';
import Animated, { FadeInDown } from 'react-native-reanimated';

import { Button, Card, GradientCard, IconBadge, Row, Screen, Txt, type IconName } from '@/components/ui';
import { Spacing } from '@/constants/theme';
import { useAiAccess } from '@/hooks/use-ai-access';
import { useAccount } from '@/lib/account';
import { useApp } from '@/lib/app-context';
import { openCheckout } from '@/lib/subscribe';

/** What Muthakara Pro gives, and the way to subscribe. Every subscribe button leads here. */
export default function Pro() {
  const { s } = useApp();
  const account = useAccount();
  const access = useAiAccess(account.signedIn);

  const features: [IconName, string, string][] = [
    ['camera-outline', s.proFeatureRead, s.proFeatureReadHint],
    ['list-outline', s.proFeatureOrganize, s.proFeatureOrganizeHint],
    ['help-circle-outline', s.proFeatureQuestions, s.proFeatureQuestionsHint],
    ['school-outline', s.proFeatureExam, s.proFeatureExamHint],
    ['flash-outline', s.proFeatureDaily, s.proFeatureDailyHint],
  ];

  return (
    <Screen title={s.proTitle}>
      <Animated.View entering={FadeInDown.duration(400)}>
        <GradientCard>
          <View style={{ gap: Spacing.two }}>
            <Txt variant="title" style={{ color: '#fff' }}>
              {s.proTitle}
            </Txt>
            <Txt style={{ color: '#fff' }}>{s.proPitch}</Txt>
            <Txt variant="heading" style={{ color: '#fff' }}>
              {s.proPrice}
            </Txt>
            <Txt variant="caption" style={{ color: '#fff' }}>
              {s.proLaunchOffer}
            </Txt>
          </View>
        </GradientCard>
      </Animated.View>

      {access?.subscribed ? (
        <Card tone="primary">
          <Txt>{s.aiSubscribed}</Txt>
        </Card>
      ) : access && access.left === 0 ? (
        <Card tone="warning">
          <Txt>{s.aiFreeLeft(0)}</Txt>
        </Card>
      ) : null}

      {features.map(([icon, title, hint], i) => (
        <Animated.View key={title} entering={FadeInDown.delay(80 * (i + 1)).duration(400)}>
          <Card>
            <Row>
              <IconBadge icon={icon} tone="accent" size={44} />
              <View style={{ flex: 1 }}>
                <Txt variant="heading">{title}</Txt>
                <Txt variant="caption" muted>
                  {hint}
                </Txt>
              </View>
            </Row>
          </Card>
        </Animated.View>
      ))}

      <Txt variant="caption" muted>
        {s.proFreeStays}
      </Txt>

      {access?.subscribed ? null : account.signedIn ? (
        <View style={{ gap: Spacing.two }}>
          <Button icon="star-outline" title={s.aiSubscribe} onPress={() => void openCheckout()} />
          <Txt variant="caption" muted>
            {s.aiSubscribeHint}
          </Txt>
        </View>
      ) : (
        <Button icon="person-circle-outline" title={s.aiSignIn} onPress={() => router.push('/account')} />
      )}
    </Screen>
  );
}
