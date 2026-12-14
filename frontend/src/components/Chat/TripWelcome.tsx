import { useId } from "react"

// Scope SVG definitions to this instance so multiple planners can coexist.
function AlpineLake() {
  const id = useId()
  const sky = id + "-sky"
  const lake = id + "-lake"
  const pine = id + "-pine"
  return (
    <svg aria-hidden="true" viewBox="145 0 395 240" className="trip-landscape">
      <defs>
        <linearGradient id={sky} x2="0" y2="1">
          <stop stopColor="var(--sky)" />
          <stop offset=".64" stopColor="var(--horizon)" />
        </linearGradient>
        <linearGradient id={lake} x2="0" y2="1">
          <stop stopColor="var(--water)" />
          <stop offset="1" stopColor="var(--deep-water)" />
        </linearGradient>
        <path
          id={pine}
          d="M0 0 -5 16 -2 15 -9 29 -4 27 -13 43 -2 41 -2 49 2 49 2 41 13 43 4 27 9 29 2 15 5 16 Z"
        />
      </defs>
      <path fill={"url(#" + sky + ")"} d="M0 0H540V160H0Z" />
      <circle cx="305" cy="81" r="52" fill="#ffb268" opacity=".14" />
      <circle cx="305" cy="81" r="38" fill="var(--sun)" />
      <g fill="none" stroke="var(--snow)" opacity=".62" strokeLinecap="round">
        <path d="M135 58h68m-39 5h64m147-30h52m-24 5h48M220 84h64" />
        <path
          d="M199 34q6-2 10 3 2-6 9-7m9 16q4-1 7 2 2-4 6-5"
          strokeWidth="2"
        />
      </g>
      <path
        fill="var(--distant)"
        d="M0 140 94 88 135 109 211 67 261 104 278 98 314 121 372 72 422 98 510 47 540 60V160H0Z"
      />
      <path
        fill="var(--ridge)"
        d="M80 152 205 92 229 105 257 99 300 130 353 94 373 87 426 35 444 55 451 53 501 108 540 88V162H80Z"
      />
      <path
        fill="var(--snow)"
        d="M352 96 373 87 426 35 444 55 451 53 483 89 451 67 455 76 439 63 442 72 425 51 410 78 412 65 389 91 395 76 378 91Z"
      />
      <path
        fill="var(--shadow-ridge)"
        d="M426 35 444 55 451 53 501 108 540 88V151H322L384 116 407 84 401 108 431 72Z"
        opacity=".55"
      />
      <path
        fill="var(--forest)"
        d="M0 111 102 87 174 109 192 108 239 129 340 155H0ZM318 155 371 137 409 130 464 100 487 101 540 68V158Z"
      />
      <path fill={"url(#" + lake + ")"} d="M0 154H540V240H0Z" />
      <path
        fill="var(--sun)"
        opacity=".6"
        d="M255 156h99l-51 3 29 2-62 1 47 3-35 3 51 2-72 2 40-4-50-3 25-4Z"
      />
      <path
        fill="none"
        stroke="var(--snow)"
        strokeLinecap="round"
        opacity=".62"
        d="M178 172h70m-10 8h49m87-14h51m-168 30h51m-100 13h58m91 6h48m-120 11h78m46-45h46"
      />
      <path fill="var(--snow)" d="M344 163v28h-19Zm3 8v20h10Z" />
      <path fill="var(--ink)" d="M321 193h40l-7 5h-27Z" />
      <path fill="var(--snow)" opacity=".35" d="M330 201h23l-9 13Z" />
      <g fill="var(--forest)">
        <path d="M374 176 423 160 462 156 540 129V181Z" />
        {Array.from({ length: 24 }, (_, i) => (
          <use
            key={i}
            href={"#" + pine}
            transform={
              "translate(" +
              (408 + i * 6) +
              " " +
              (152 - i * 0.8) +
              ") scale(" +
              (0.25 + ((i * 7) % 11) / 30) +
              ")"
            }
          />
        ))}
      </g>
      <g fill="var(--ink)">
        <path d="M0 167 106 155 192 189 236 216 272 240H0ZM368 240 421 221 475 201 540 168V240Z" />
        {[
          [158, 123, 1.5],
          [184, 144, 1.2],
          [202, 175, 0.7],
          [426, 183, 0.9],
          [447, 150, 1.4],
          [469, 163, 1],
          [488, 106, 2.1],
          [512, 119, 1.7],
          [534, 61, 3.2],
        ].map(([x, y, scale]) => (
          <use
            key={x}
            href={"#" + pine}
            transform={"translate(" + x + " " + y + ") scale(" + scale + ")"}
          />
        ))}
      </g>
    </svg>
  )
}

export default function TripWelcome() {
  return (
    <div className="trip-welcome">
      <div>
        <h1>Plan a trip</h1>
        <p>Find flights, hotels and things to do in one search.</p>
      </div>
      <div className="travel-stamp" aria-hidden="true">
        <AlpineLake />
        <svg
          className="postmark"
          viewBox="0 0 160 90"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
        >
          <circle cx="45" cy="45" r="41" />
          <circle cx="45" cy="45" r="35" />
          <path
            d="m24 42 15 3 14-19 4 1-7 20 11 4 7-5 2 1-5 8-1 8-3-1-3-7-11-3-8 17-4-1 2-18-13-6z"
            fill="currentColor"
            stroke="none"
          />
          {[28, 37, 46, 55].map((y) => (
            <path key={y} d={"M81 " + y + " q16 9 34 0t42 0"} />
          ))}
        </svg>
      </div>
    </div>
  )
}
