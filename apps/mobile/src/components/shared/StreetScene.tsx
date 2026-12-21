import React from 'react';
import Svg, { Circle, G, Path, Rect } from 'react-native-svg';

// A single scalable neighbourhood for the welcome screen and the dashboard.
function WindowPane({
  x,
  y,
  lit = false,
}: {
  x: number;
  y: number;
  lit?: boolean;
}) {
  return (
    <G x={x} y={y}>
      <Rect width={20} height={29} fill='#FFFAE9' />
      <Path fill={lit ? '#FFBA66' : '#19605B'} d='M2 2h16v25H2z' />
      <Path d='M10 2v25M2 12h16' stroke='#FFF8E6' strokeWidth={1.6} />
      <Path d='M-2 29h24v3H-2z' fill='#A87759' />
    </G>
  );
}
export const StreetScene = React.memo(function StreetScene() {
  return (
    <Svg
      width='100%'
      height='100%'
      viewBox='0 0 400 264'
      preserveAspectRatio='xMidYMax meet'
      accessible={false}
    >
      <Circle cx={254} cy={102} r={83} fill='#167063' />
      <Circle cx={254} cy={102} r={67} fill='#238B79' />
      <Circle cx={254} cy={102} r={55} fill='#FFD285' />
      <Path
        d='M40 75h120c-3-8-13-11-22-10-8-21-37-19-45-2-16-9-32-1-35 7Z M276 86h98c-10-8-18-7-24-6-11-18-37-15-42-1-12-4-19-1-21 5Z'
        fill='#B0EDCE'
      />
      <Path
        d='M128 40q9-3 14 6 2-8 12-10M99 50q7-3 11 4 3-7 9-8M311 25q8-2 13 6 3-8 11-9'
        fill='none'
        stroke='#FFF5CF'
        strokeWidth={2}
        strokeLinecap='round'
      />
      <Path
        d='M0 178l34-37 69 14 45-36 103 43 81-50 68 44v108H0z'
        fill='#136155'
      />
      {[35, 354, 374].map((x, i) => (
        <G key={x} x={x} y={i * 16}>
          <Path
            d='M-18 163Q-20 93 0 92q19 0 20 71c2 42-40 42-38 0'
            fill={i === 1 ? '#6AC29D' : '#36A980'}
          />
          <Path
            d='M0 215v-98m0 29 9-12m-9 34-11-16'
            stroke='#124C45'
            strokeWidth='3'
            fill='none'
          />
        </G>
      ))}
      <Path fill='#ED9063' d='M60 142h100v85H60zM244 142h91v85h-91Z' />
      <Path
        d='M47 144l27-37h71l29 37ZM232 144l35-42h46l34 42Z'
        fill='#082F31'
      />
      <Path d='M60 144h81l-3 9H60zM254 144h81v9h-81z' fill='#CD634E' />
      <Path d='M113 118l42-55h92l42 55Z' fill='#062E30' />
      <Path d='M223 82V48h19v55z' fill='#E98558' />
      <Path d='M220 45h25v6h-25z' fill='#FFBB7B' />
      <Path d='M128 112h148v115H128z' fill='#EDB680' />
      <Path d='M182 103l49-48 45 52v120h-94z' fill='#FFE6B4' />
      <Path
        d='M116 116h59l56-62 53 62'
        stroke='#FFF4D6'
        strokeWidth='7'
        fill='none'
      />
      <Path
        d='M172 113l59-65 57 65'
        stroke='#0C3736'
        strokeWidth='7'
        fill='none'
      />
      <Circle cx={231} cy={97} r={11} fill='#FFF9EE' />
      <Circle cx={231} cy={97} r={8} fill='#33796C' />
      <Path d='M231 89v16M223 97h16' stroke='#FFE9BF' strokeWidth={2} />
      {[78, 147, 202, 240, 294].map((x, i) => (
        <WindowPane
          x={x}
          key={x}
          y={i === 0 || i === 4 ? 159 : 126}
          lit={i % 2 === 0}
        />
      ))}
      <WindowPane x={147} y={176} lit />
      <WindowPane x={202} y={176} />
      <Path
        d='M236 226v-41a14 14 0 0 1 28 0v41'
        fill='#0F7566'
        stroke='#FFFAE6'
        strokeWidth={4}
      />
      <Path d='M242 188a8 8 0 0 1 16 0Z' fill='#FFD179' />
      <Circle cx={257} cy={202} r={2} fill='#FFD179' />
      <Path
        d='M0 237v-42q24-37 51 2 28-18 46 17 38-32 62 8 44-15 66 4h50q12-36 44-23 13-38 41-7 21-26 40-14v56Z'
        fill='#249473'
      />
      <Path
        d='M0 264v-56q27-15 53 9 42-14 76 14 31-12 77 1l37-6h21l26 7q13-15 42-12 22-36 68-19v62Z'
        fill='#073B35'
      />
      <Path d='M235 224h30l14 7h-59zm-21 11h75l16 7H195z' fill='#71BE9F' />
      {[34, 53, 89, 103, 169, 317, 342, 364].map((x, i) => (
        <Circle
          key={x}
          cx={x}
          cy={i % 2 === 0 ? 212 : 204}
          r={2.6}
          fill='#FFCB72'
        />
      ))}
    </Svg>
  );
});
