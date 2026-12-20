import { useState, type JSX } from 'react'
import { useTranslation } from 'react-i18next'
import { Slider } from '../components/Slider'
import { useAppearance } from '../home/useAppearance'
import { playSound } from '../sound/useSound'
import { SettingRow, Switch } from './SettingRow'

/**
 * Settings › Sound (v0.3.0 design §5): button sounds on or off, and how loud. They are on by
 * default, at a low volume. The volume is heard at once: letting go of the slider plays a soft
 * click at the new level.
 */
export function SoundSettings(): JSX.Element | null {
  const { t } = useTranslation()
  const { value, set } = useAppearance()
  // The slider follows the hand; the volume is stored (and heard) when he lets go.
  const [held, setHeld] = useState<number | null>(null)
  if (!value) return null
  const volume = held ?? value.soundVolume

  const commit = (): void => {
    if (held === null) return
    const next = held
    setHeld(null)
    // Heard at the new level once it has been stored and the player follows it.
    void set({ soundVolume: next }).then(() => playSound('soft'))
  }

  return (
    <div className="setting-rows">
      <SettingRow title={t('settings.sound.title')} description={t('settings.sound.text')}>
        {(labelId) => (
          <Switch
            checked={value.sounds}
            labelledBy={labelId}
            onChange={(on) => void set({ sounds: on })}
          />
        )}
      </SettingRow>
      {value.sounds && (
        <SettingRow
          title={t('settings.sound.volume')}
          description={t('settings.sound.volume_text')}
        >
          {(labelId) => (
            <div className="sitting-setting">
              <Slider
                aria-labelledby={labelId}
                // It plays its own sample when let go: no tick per step on top of that.
                data-no-tick=""
                min={0}
                max={100}
                step={5}
                value={volume}
                onChange={(e) => setHeld(Number(e.target.value))}
                onPointerUp={commit}
                onKeyUp={commit}
                onBlur={commit}
              />
              <b className="sitting-set">{volume}%</b>
            </div>
          )}
        </SettingRow>
      )}
    </div>
  )
}
