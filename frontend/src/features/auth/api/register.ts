import { UserResponse } from "../export";
import storage from "../../../utils/storage.ts";
import { HttpError } from "../../../utils/errorMessage.ts";

export type RegisterCredentialsDTO = {
  name: string;
  mail: string;
  password: string;
};

export const register = async (
  data: RegisterCredentialsDTO,
): Promise<UserResponse> => {
  const token = storage.getToken();
  const response = await fetch(
    `${import.meta.env.VITE_BACKEND_URL}/link-user-group/user`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        // An admin creating an account from the admin panel: the backend
        // allows it even when public sign-up is disabled.
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        name: data.name,
        mail: data.mail,
        password: data.password,
        preferredLanguage: navigator.language.split("-")[0],
      }),
    },
  );
  if (!response.ok) {
    if (response.status === 409) {
      // RegisterForm reads `status` to show the translated message.
      throw Object.assign(
        new Error("a user with this email or username already exists"),
        { status: 409 },
      );
    }
    if (response.status === 403) {
      throw new HttpError(403, "Account creation is disabled");
    }
    throw new HttpError(response.status, "Failed to create user");
  }
  const user = await response.json();
  return user;
};
