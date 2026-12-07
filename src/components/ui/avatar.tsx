"use client";

import * as AvatarPrimitive from "@radix-ui/react-avatar";
import * as React from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

function Avatar({ className, ...props }: React.ComponentProps<typeof AvatarPrimitive.Root>) {
  return (
    <AvatarPrimitive.Root
      data-slot="avatar"
      className={cn(
        "relative flex size-8 shrink-0 overflow-hidden rounded-full border border-border",
        className
      )}
      {...props}
    />
  );
}

type AvatarImageStatus = "idle" | "loading" | "loaded" | "error";

function AvatarImage({ ...props }: React.ComponentProps<typeof AvatarPrimitive.Image>) {
  const srcKey = typeof props.src === "string" ? props.src : "";
  return <AvatarImageInner key={srcKey} {...props} />;
}

function AvatarImageInner({
  className,
  onLoad,
  onLoadingStatusChange,
  ...props
}: React.ComponentProps<typeof AvatarPrimitive.Image>) {
  const [status, setStatus] = React.useState<AvatarImageStatus>(props.src ? "loading" : "error");

  const handleLoad = React.useCallback(
    (e: React.SyntheticEvent<HTMLImageElement>) => {
      setStatus("loaded");
      onLoad?.(e);
    },
    [onLoad]
  );

  const handleLoadingStatusChange = React.useCallback(
    (nextStatus: AvatarImageStatus) => {
      setStatus(nextStatus);
      onLoadingStatusChange?.(nextStatus);
    },
    [onLoadingStatusChange]
  );

  const showSkeleton = status === "loading" && Boolean(props.src);

  return (
    <>
      {showSkeleton && (
        <div className="absolute inset-0 z-10 bg-muted rounded-full overflow-hidden">
          <Skeleton className="size-full rounded-full" />
        </div>
      )}
      <AvatarPrimitive.Image
        data-slot="avatar-image"
        className={cn("aspect-square size-full", status !== "loaded" && "opacity-0", className)}
        onLoad={handleLoad}
        onLoadingStatusChange={handleLoadingStatusChange}
        {...props}
      />
    </>
  );
}

function AvatarFallback({
  className,
  ...props
}: React.ComponentProps<typeof AvatarPrimitive.Fallback>) {
  return (
    <AvatarPrimitive.Fallback
      data-slot="avatar-fallback"
      className={cn(
        "bg-blue-600 text-white flex size-full items-center justify-center rounded-full",
        className
      )}
      {...props}
    />
  );
}

export { Avatar, AvatarFallback, AvatarImage };
