import { useEffect, useRef, useState } from 'react'
import { PauseIcon, PlayIcon } from './icons'

const SKIP_SECONDS = 15
const SPEEDS = [1, 1.25, 1.5, 0.75]

const MEDIA_ACTIONS = ['play', 'pause', 'seekbackward', 'seekforward', 'seekto']

function setMediaAction(action, handler) {
  try {
    navigator.mediaSession.setActionHandler(action, handler)
  } catch {
    // This browser does not know the action
  }
}

const formatTime = seconds => {
  const total = Math.floor(seconds)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}

const formatSpeed = speed => `${String(speed).replace('.', ',')}×`

/**
 * Player for a self-hosted episode
 *
 * @param {string} src - MP3 URL
 * @param {string|null} [countUrl] - Address of the stats service that counts this play
 * @param {number} seconds - Duration, shown before the file is loaded
 * @param {string} title - Episode title (lock screen, screen readers)
 */
function AudioPlayer({ src, countUrl, seconds, title }) {
  const audioRef = useRef(null)
  const isCountedRef = useRef(false)
  const [isPlaying, setIsPlaying] = useState(false)
  const [isBuffering, setIsBuffering] = useState(false)
  const [hasError, setHasError] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(seconds)
  const [speed, setSpeed] = useState(SPEEDS[0])

  const seekTo = time => {
    const target = Math.min(Math.max(time, 0), duration)
    audioRef.current.currentTime = target
    setCurrentTime(target)
  }

  const play = () => {
    const audio = audioRef.current
    if (hasError) {
      // Start over after a network error, from where the listener was
      setHasError(false)
      audio.load()
      audio.currentTime = currentTime
    }
    audio.playbackRate = speed // load() resets it
    // Rejected when paused before it starts (harmless) or on errors (see onError)
    audio.play().catch(() => {})
  }

  const togglePlay = () => (isPlaying ? audioRef.current.pause() : play())

  const changeSpeed = () => {
    const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]
    audioRef.current.playbackRate = next
    setSpeed(next)
  }

  // Playing through the stats service would be simpler, but when it answers with an error,
  // Safari waits forever. This way a listener never notices a service that is down or blocked.
  const countPlay = () => {
    if (!countUrl || isCountedRef.current) return
    isCountedRef.current = true
    // It answers with a redirect to the file, which is playing already
    fetch(countUrl, { redirect: 'manual' }).catch(() => {})
  }

  // Lock screen, headphones and car controls
  useEffect(() => {
    if (!isPlaying || !('mediaSession' in navigator)) return
    const { mediaSession } = navigator
    const audio = audioRef.current
    const skip = offset => {
      audio.currentTime = Math.max(audio.currentTime + offset, 0)
    }
    const actions = {
      play: () => audio.play(),
      pause: () => audio.pause(),
      seekbackward: () => skip(-SKIP_SECONDS),
      seekforward: () => skip(SKIP_SECONDS),
      seekto: ({ seekTime }) => {
        audio.currentTime = seekTime
      },
    }

    mediaSession.metadata = new window.MediaMetadata({
      title,
      artist: 'Chlieb náš každodenný',
      artwork: [{ src: '/podcast/cover.jpg', sizes: '2316x2316', type: 'image/jpeg' }],
    })
    for (const action of MEDIA_ACTIONS) setMediaAction(action, actions[action])
  }, [isPlaying, title])

  // Without this, the lock screen could still start the recording of the previous day
  useEffect(() => {
    const audio = audioRef.current
    return () => {
      audio.pause()
      if (!('mediaSession' in navigator)) return
      navigator.mediaSession.metadata = null
      for (const action of MEDIA_ACTIONS) setMediaAction(action, null)
    }
  }, [])

  return (
    <section
      aria-label={`Nahrávka: ${title}`}
      className="my-8 flex items-center gap-4 md:gap-6 rounded-2xl border border-chnk-primary bg-chnk-primary-2/40 px-4 py-4 md:px-6 md:py-5"
    >
      <audio
        ref={audioRef}
        src={src}
        preload="none"
        onPlay={() => setIsPlaying(true)}
        onPause={() => {
          setIsPlaying(false)
          setIsBuffering(false)
        }}
        onWaiting={() => setIsBuffering(true)}
        onPlaying={() => {
          setIsBuffering(false)
          countPlay()
        }}
        onTimeUpdate={event => setCurrentTime(event.currentTarget.currentTime)}
        onDurationChange={event => {
          const { duration: exact } = event.currentTarget
          if (Number.isFinite(exact)) setDuration(exact)
        }}
        onError={() => {
          setHasError(true)
          setIsPlaying(false)
          setIsBuffering(false)
        }}
      />

      <button
        type="button"
        onClick={togglePlay}
        aria-label={isPlaying ? 'Pozastaviť' : 'Prehrať'}
        className="flex h-14 w-14 md:h-16 md:w-16 shrink-0 items-center justify-center rounded-full bg-chnk-dark text-chnk-primary transition-transform hover:scale-105 active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-chnk-dark motion-reduce:transition-none"
      >
        <span className={isBuffering ? 'animate-pulse' : ''}>
          {isPlaying ? <PauseIcon /> : <PlayIcon />}
        </span>
      </button>

      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-3">
          <p className="font-display font-bold text-base md:text-lg text-chnk-dark" role="status">
            {hasError ? 'Nahrávku sa nepodarilo načítať. Skús to znova.' : 'Vypočuj si zamyslenie'}
          </p>
          <PlayerButton onClick={changeSpeed} label={`${formatSpeed(speed)}, zmeniť rýchlosť`}>
            {formatSpeed(speed)}
          </PlayerButton>
        </div>

        <input
          type="range"
          min="0"
          max={Math.round(duration)}
          step="1"
          value={Math.min(Math.floor(currentTime), Math.round(duration))}
          onChange={event => seekTo(Number(event.target.value))}
          aria-label="Pozícia v nahrávke"
          aria-valuetext={`${formatTime(currentTime)} z ${formatTime(duration)}`}
          className="audio-seek"
          style={{ '--progress': `${duration > 0 ? (currentTime / duration) * 100 : 0}%` }}
        />

        <div className="flex items-center justify-between font-body text-sm tabular-nums text-chnk-dark/70">
          <span>{formatTime(currentTime)}</span>
          <div className="flex gap-2">
            <PlayerButton
              onClick={() => seekTo(currentTime - SKIP_SECONDS)}
              label={`−${SKIP_SECONDS} s, posunúť späť`}
            >
              −{SKIP_SECONDS} s
            </PlayerButton>
            <PlayerButton
              onClick={() => seekTo(currentTime + SKIP_SECONDS)}
              label={`+${SKIP_SECONDS} s, posunúť dopredu`}
            >
              +{SKIP_SECONDS} s
            </PlayerButton>
          </div>
          <span>{formatTime(duration)}</span>
        </div>
      </div>
    </section>
  )
}

function PlayerButton({ onClick, label, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="min-h-[32px] min-w-[52px] shrink-0 rounded-full border border-chnk-dark/20 px-2 font-body text-sm tabular-nums text-chnk-dark transition-colors hover:bg-chnk-dark/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-chnk-dark"
    >
      {children}
    </button>
  )
}

export default AudioPlayer
