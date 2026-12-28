import { useState } from 'react';
import { Button, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import toast from 'react-hot-toast';
import { toastError } from '../../../utils/toastError.tsx';
import type { User } from '../../auth/types/types.ts';
import type { PaidPlan, PlanStatus } from '../../user-setting/api/billing.ts';
import { useGrantPlan } from '../api/adminUsers.ts';

const PAID_PLANS: PaidPlan[] = ['pro', 'max'];

/** The day in a year, as a date field wants it: a usual length for a gift. */
const inOneYear = () => {
  const date = new Date();
  date.setFullYear(date.getFullYear() + 1);
  return date.toLocaleDateString('sv-SE');
};

/** The plan of a user, and a way to give them one without payment. */
export const AdminUserPlan = ({
  user,
  status,
}: {
  user: Pick<User, 'id' | '_isAdmin'>;
  status: PlanStatus;
}) => {
  const { t, i18n } = useTranslation();
  const [plan, setPlan] = useState<PaidPlan>('pro');
  const [until, setUntil] = useState(inOneYear);
  const grant = useGrantPlan(user.id);

  if (user._isAdmin) {
    return <Typography>{t('admin_user_plan_admin')}</Typography>;
  }

  const save = (granted: { plan: PaidPlan; until: string } | null) =>
    grant.mutate(granted, {
      onSuccess: () => toast.success(t('admin_user_plan_saved')),
      onError: (error) =>
        toastError(t, {
          what: t('admin_user_plan_failed'),
          error,
          retry: () => save(granted),
        }),
    });
  const { subscription, granted } = status;

  return (
    <Stack spacing={2}>
      <Stack>
        <Typography>
          {t('admin_user_plan_current', { plan: t(`plans.${status.plan}`) })}
        </Typography>
        {subscription && (
          <Typography variant="body2" color="text.secondary">
            {t('admin_user_plan_subscription', {
              plan: subscription.plan ? t(`plans.${subscription.plan}`) : '?',
              status: subscription.status,
            })}
          </Typography>
        )}
        {granted && (
          <Typography variant="body2" color="text.secondary">
            {t('admin_user_plan_granted', {
              plan: t(`plans.${granted.plan}`),
              date: new Date(granted.until).toLocaleDateString(i18n.language, {
                dateStyle: 'long',
              }),
            })}
          </Typography>
        )}
      </Stack>
      <Stack
        component="form"
        direction="row"
        spacing={1}
        useFlexGap
        sx={{ flexWrap: 'wrap', alignItems: 'center' }}
        onSubmit={(event) => {
          event.preventDefault();
          save({ plan, until });
        }}
      >
        <TextField
          select
          size="small"
          label={t('admin_user_plan_label')}
          value={plan}
          onChange={(event) => setPlan(event.target.value as PaidPlan)}
          sx={{ minWidth: 150 }}
        >
          {PAID_PLANS.map((value) => (
            <MenuItem key={value} value={value}>
              {t(`plans.${value}`)}
            </MenuItem>
          ))}
        </TextField>
        <TextField
          required
          type="date"
          size="small"
          label={t('admin_user_plan_until')}
          value={until}
          onChange={(event) => setUntil(event.target.value)}
          slotProps={{
            inputLabel: { shrink: true },
            htmlInput: { min: new Date().toLocaleDateString('sv-SE') },
          }}
        />
        <Button type="submit" variant="outlined" disabled={grant.isPending}>
          {t('admin_user_plan_give')}
        </Button>
        {granted && (
          <Button
            color="warning"
            disabled={grant.isPending}
            onClick={() => save(null)}
          >
            {t('admin_user_plan_remove')}
          </Button>
        )}
      </Stack>
      <Typography variant="body2" color="text.secondary">
        {t('admin_user_plan_explain')}
      </Typography>
    </Stack>
  );
};
