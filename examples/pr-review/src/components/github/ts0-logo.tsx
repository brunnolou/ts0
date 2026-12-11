import type { ComponentProps } from "react"
import { cn } from "@/lib/utils"

type Ts0LogoProps = Omit<ComponentProps<"svg">, "children"> & {
  /** Rendered width and height in pixels. */
  readonly size?: number
}

/** The pixelated ts0 mark, copied from `assets/logo.svg`. */
function Ts0Logo({ size = 24, className, ...props }: Ts0LogoProps) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 40 40"
      width={size}
      height={size}
      role="img"
      aria-label="ts0 logo"
      data-slot="ts0-logo"
      shapeRendering="crispEdges"
      className={cn("shrink-0", className)}
      {...props}
    >
      <rect
        x="0.5"
        y="0.5"
        width="39"
        height="39"
        fill="#17191d"
        stroke="#7b808b"
        strokeWidth="1"
      />
      <g fill="#99ffd0" stroke="none">
        <path
          transform="translate(10 35) scale(.02 -.02)"
          d="M114 76V456H38V532H114V646H190V532H342V456H190V76H342V0H190V38H152V76Z"
        />
        <path
          transform="translate(9.75 35) scale(.02 -.02)"
          d="M418 76V152H494V114H532V76H760V190H684V228H532V266H456V342H418V418H456V494H494V532H760V494H798V456H836V380H760V456H532V418H494V342H532V304H684V266H798V228H836V76H798V38H760V0H494V38H456V76Z"
        />
        <path
          transform="translate(9.25 35) scale(.02 -.02)"
          d="M1140 266V190H1102V114H1064V76H1254V114H1292V190H1330V532H1292V494H1254V418H1216V342H1178V266ZM1102 266V342H1140V418H1178V494H1216V570H1254V646H1064V608H1026V532H988V190H1064V266ZM988 38V114H950V190H912V532H950V608H988V684H1064V722H1254V684H1330V608H1368V532H1406V190H1368V114H1330V38H1254V0H1064V38Z"
        />
      </g>
    </svg>
  )
}

export { Ts0Logo }
export type { Ts0LogoProps }
