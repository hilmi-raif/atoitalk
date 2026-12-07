import { errorLog } from "@/lib/logger";
import { authService } from "@/services";
import { useAuthStore, useChatStore, useUIStore } from "@/store";
import type {
  ApiError,
  AuthResponse,
  ChangeEmailRequest,
  ChangePasswordRequest,
  DeleteAccountRequest,
  GoogleInitResponse,
  GoogleLoginRequest,
  LoginRequest,
  RegisterUserRequest,
  ResetPasswordRequest,
} from "@/types";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { AxiosError } from "axios";

export function useLogin() {
  const setCredentials = useAuthStore((state) => state.setCredentials);

  return useMutation<AuthResponse, AxiosError<ApiError, unknown>, LoginRequest>({
    mutationFn: (data) => authService.login(data),
    retry: false,
    onSuccess: (response) => {
      useUIStore.getState().setGlobalLoading(true, "Logging In");
      setCredentials(response.token, response.user);
    },
  });
}

export function useRegister() {
  return useMutation<AuthResponse, AxiosError<ApiError, unknown>, RegisterUserRequest>({
    mutationFn: (data) => authService.register(data),
    retry: false,
  });
}

export function useGoogleLogin() {
  const setCredentials = useAuthStore((state) => state.setCredentials);

  return useMutation<AuthResponse, AxiosError<ApiError, unknown>, GoogleLoginRequest>({
    mutationFn: (data) => authService.googleLogin(data),
    retry: false,
    onSuccess: (response) => {
      useUIStore.getState().setGlobalLoading(true, "Logging In");
      setCredentials(response.token, response.user);
    },
  });
}

export function useInitGoogleAuth() {
  return useMutation<GoogleInitResponse, AxiosError<ApiError, unknown>, void>({
    mutationFn: () => authService.initGoogleAuth(),
    retry: false,
  });
}

export function useResetPassword() {
  return useMutation<void, AxiosError<ApiError, unknown>, ResetPasswordRequest>({
    mutationFn: (data) => authService.resetPassword(data),
    retry: false,
  });
}

export function useChangeEmail() {
  const queryClient = useQueryClient();

  return useMutation<void, AxiosError<ApiError, unknown>, ChangeEmailRequest>({
    mutationFn: (data) => authService.changeEmail(data),
    retry: false,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["user", "current"] });
    },
  });
}

export function useChangePassword() {
  return useMutation<void, AxiosError<ApiError, unknown>, ChangePasswordRequest>({
    mutationFn: (data) => authService.changePassword(data),
    retry: false,
  });
}

export function useDeleteAccount() {
  return useMutation<void, AxiosError<ApiError, unknown>, DeleteAccountRequest>({
    mutationFn: (data) => authService.deleteAccount(data),
    retry: false,
  });
}

export function useLogout() {
  const logout = useAuthStore((state) => state.logout);
  const queryClient = useQueryClient();

  return async () => {
    try {
      await authService.logout();
    } catch (error) {
      errorLog("Logout failed:", error);
    } finally {
      logout();
      queryClient.clear();
      useChatStore.getState().reset();
      useUIStore.getState().reset();
    }
  };
}
