import type { ComponentPropsWithoutRef } from "react";

type PageContainerProps = ComponentPropsWithoutRef<"main">;

export default function PageContainer({
  className = "",
  ...props
}: PageContainerProps) {
  return (
    <main
      {...props}
      className={`mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 xl:px-10 xl:py-8 ${className}`.trim()}
    />
  );
}
