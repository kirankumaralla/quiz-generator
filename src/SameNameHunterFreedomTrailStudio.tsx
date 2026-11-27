import React from 'react';
import {Audio} from '@remotion/media';
import {staticFile} from 'remotion';

export const SameNameHunterFreedomTrailStudio: React.FC = () => {
	return (
		<Audio
			src={staticFile("audio/Same Name Hunter - Freedom Trail Studio.mp3")}
			durationInFrames={5387}
		/>
	);
};
