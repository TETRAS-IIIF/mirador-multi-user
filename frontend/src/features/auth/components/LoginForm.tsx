import { Button, Box } from "@mui/material";
import Grid from "@mui/material/Grid";
import FormField from "components/elements/FormField.tsx";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { LoginFormData, LoginSchema } from "../types/types.ts";
import { useLogin } from "../../../utils/auth.tsx";
import { LoginCredentialsDTO } from "../api/login.ts";
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { useState } from "react";
import { BackendError, ErrorCode } from "../../../utils/error.code.ts";
import { SubscriptionRequired } from "./SubscriptionRequired.tsx";
import { isNetworkError } from "../../../utils/errorMessage.ts";
import { toastError } from "../../../utils/toastError.tsx";

export const LoginForm = () => {
  const navigate = useNavigate();
  const { t } = useTranslation();
  const { mutateAsync: loginUser } = useLogin();
  // Set when login is refused for lack of an active subscription.
  const [subscriptionUrl, setSubscriptionUrl] = useState<
    string | null | undefined
  >(undefined);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormData>({
    resolver: zodResolver(LoginSchema),
    mode: "onSubmit",
  });

  const onSubmit = async (data: LoginCredentialsDTO) => {
    setSubscriptionUrl(undefined);
    try {
      await loginUser(data, { onSuccess: () => navigate("/app/projects") });
    } catch (error) {
      if ((error as BackendError)?.code === ErrorCode.SUBSCRIPTION_REQUIRED) {
        setSubscriptionUrl((error as BackendError).subscriptionUrl ?? null);
        return;
      }
      console.error("Login error:", error);
      // Refusals are told by login(); here only "the server can't be reached".
      if (isNetworkError(error)) {
        toastError(t, { what: t("signInFailed"), error });
      }
    }
  };

  return (
    <Box component="form" onSubmit={handleSubmit(onSubmit)} noValidate sx={{ width: "100%" }}>
      <Grid container spacing={{ xs: 2, sm: 2.5 }} sx={{ flexDirection: 'column', width: "100%" }}>
        {subscriptionUrl !== undefined && (
          <Grid size={12}>
            <SubscriptionRequired subscriptionUrl={subscriptionUrl} />
          </Grid>
        )}
        <Grid size={12}>
          <FormField
            type="email"
            placeholder={t("mail")}
            name="mail"
            required
            register={register}
            error={errors.mail}
            fullWidth
          />
        </Grid>

        <Grid  size={12}>
          <FormField
            type="password"
            placeholder={t("password")}
            name="password"
            required
            register={register}
            error={errors.password}
            fullWidth
          />
        </Grid>

        <Grid size={12}>
          <Box sx={{ display: "flex", justifyContent: "flex-end" }}>
            <Button
              type="button"
              variant="text"
              onClick={() => (window.location.href = "/forgot-password")}
              sx={{ px: 0, minWidth: 0, textTransform: "none" }}
            >
              {t("forgot-password")}
            </Button>
          </Box>
        </Grid>

        <Grid size={12}>
          <Button
            type="submit"
            variant="contained"
            fullWidth
            disabled={isSubmitting}
            sx={{ py: 1.25, borderRadius: 2 }}
          >
            {t("submit")}
          </Button>
        </Grid>
      </Grid>
    </Box>
  );
};
