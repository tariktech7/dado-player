import React from 'react';
import { Composition } from 'remotion';
import { DadoFilm, FPS, TOTAL } from './Film';

export const RemotionRoot: React.FC = () => (
  <>
    <Composition
      id="Landscape"
      component={DadoFilm}
      durationInFrames={TOTAL}
      fps={FPS}
      width={1920}
      height={1080}
      defaultProps={{ portrait: false }}
    />
    <Composition
      id="Portrait"
      component={DadoFilm}
      durationInFrames={TOTAL}
      fps={FPS}
      width={1080}
      height={1920}
      defaultProps={{ portrait: true }}
    />
  </>
);
