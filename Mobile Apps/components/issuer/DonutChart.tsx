/**
 * Dependency-free donut chart (stands in for the website's Recharts <PieChart>
 * with innerRadius/outerRadius/paddingAngle). The ring is drawn from thin
 * radial ticks; tapping the ring or a legend row selects a segment and shows
 * its value in the centre, in place of the website's hover tooltip.
 */
import { memo, useMemo } from 'react'
import { StyleSheet, Text, View, type GestureResponderEvent } from 'react-native'
import { Pressable } from '@/components/ui/pressable'
import { H } from '@/constants/dashboardTheme'

export type DonutSegment = { name: string; value: number; color: string }

const TICKS = 180 // 2° per tick

type Props = {
  segments: DonutSegment[]
  size?: number
  thickness?: number
  /** Degrees left empty between segments (website paddingAngle = 3). */
  gapDegrees?: number
  centerValue: string
  centerLabel: string
  selected: string | null
  onSelect: (name: string | null) => void
}

function DonutChartBase({ segments, size = 200, thickness = 26, gapDegrees = 3, centerValue, centerLabel, selected, onSelect }: Props) {
  const total = segments.reduce((sum, seg) => sum + seg.value, 0)

  // Angular range of each segment, clockwise from 12 o'clock.
  const ranges = useMemo(() => {
    const sweeps = segments.map(seg => (total ? (seg.value / total) * 360 : 0))
    return segments.map((seg, i) => {
      const start = sweeps.slice(0, i).reduce((sum, v) => sum + v, 0)
      return { name: seg.name, color: seg.color, start, end: start + sweeps[i] }
    })
  }, [segments, total])

  const ticks = useMemo(() => {
    const radius = size / 2 - thickness / 2
    const width = ((2 * Math.PI * (size / 2)) / TICKS) * 1.15
    const halfGap = segments.length > 1 ? gapDegrees / 2 : 0
    return Array.from({ length: TICKS }, (_, i) => {
      const angle = (i + 0.5) * (360 / TICKS)
      const range = ranges.find(r => angle >= r.start + halfGap && angle < r.end - halfGap)
      if (!range) return null
      const rad = (angle * Math.PI) / 180
      return {
        key: i,
        name: range.name,
        color: range.color,
        left: size / 2 + radius * Math.sin(rad) - width / 2,
        top: size / 2 - radius * Math.cos(rad) - thickness / 2,
        width,
        angle,
      }
    }).filter((t): t is NonNullable<typeof t> => t !== null)
  }, [ranges, segments.length, size, thickness, gapDegrees])

  const handlePress = (event: GestureResponderEvent) => {
    const { locationX, locationY } = event.nativeEvent
    const dx = locationX - size / 2
    const dy = locationY - size / 2
    const distance = Math.sqrt(dx * dx + dy * dy)
    if (distance < size / 2 - thickness - 6 || distance > size / 2 + 6) return onSelect(null)
    const angle = (Math.atan2(dx, -dy) * 180) / Math.PI
    const normalised = angle < 0 ? angle + 360 : angle
    const hit = ranges.find(r => normalised >= r.start && normalised < r.end)
    onSelect(hit && hit.name !== selected ? hit.name : null)
  }

  const active = segments.find(seg => seg.name === selected)

  return (
    <Pressable
      onPress={handlePress}
      accessibilityRole="image"
      accessibilityLabel={`${centerValue} ${centerLabel}: ${segments.map(seg => `${seg.name} ${seg.value}`).join(', ')}`}
      style={{ width: size, height: size, alignSelf: 'center' }}
    >
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {ticks.map(t => (
          <View
            key={t.key}
            style={{
              position: 'absolute',
              left: t.left,
              top: t.top,
              width: t.width,
              height: thickness,
              backgroundColor: t.color,
              opacity: selected && selected !== t.name ? 0.3 : 1,
              transform: [{ rotate: `${t.angle}deg` }],
            }}
          />
        ))}
        <View style={s.center}>
          <Text style={s.centerValue}>{active ? active.value.toLocaleString() : centerValue}</Text>
          <Text style={s.centerLabel} numberOfLines={2}>{active ? active.name : centerLabel}</Text>
        </View>
      </View>
    </Pressable>
  )
}

export const DonutChart = memo(DonutChartBase)

const s = StyleSheet.create({
  center: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 44 },
  centerValue: { fontSize: 24, fontWeight: '800', color: H.navy },
  centerLabel: { fontSize: 12, fontWeight: '500', color: '#94A3B8', textAlign: 'center' },
})
