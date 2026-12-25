/**
 * Loads backend data for a screen with the signed-in user's Clerk token.
 * Mirrors the website's load-on-mount pattern (loading → data, or error) and
 * also refreshes whenever the screen regains focus, so changes made on the
 * website appear when the user returns to the tab.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '@clerk/expo'
import { useFocusEffect } from 'expo-router'

export function useApiToken() {
  const { getToken } = useAuth()
  return useCallback(async () => {
    const token = await getToken()
    if (!token) throw new Error('Your secure session is unavailable.')
    return token
  }, [getToken])
}

export function useApiQuery<T>(fetcher: (token: string) => Promise<T>, fallbackError: string) {
  const requireToken = useApiToken()
  const [data, setData] = useState<T | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const fetcherRef = useRef(fetcher)
  const requestId = useRef(0)
  const mounted = useRef(true)

  useEffect(() => {
    fetcherRef.current = fetcher
  })
  useEffect(() => {
    mounted.current = true
    return () => { mounted.current = false }
  }, [])

  /** Fetches; `quiet` keeps current data on screen (focus refresh) instead of showing the loading state. */
  const load = useCallback(async (quiet = false) => {
    const id = ++requestId.current
    if (!quiet) setLoading(true)
    try {
      const result = await fetcherRef.current(await requireToken())
      if (mounted.current && id === requestId.current) {
        setData(result)
        setError('')
      }
    } catch (loadError) {
      if (mounted.current && id === requestId.current) {
        setError(loadError instanceof Error ? loadError.message : fallbackError)
      }
    } finally {
      if (mounted.current && id === requestId.current) setLoading(false)
    }
  }, [fallbackError, requireToken])
  const reload = useCallback(() => load(false), [load])

  const loadedOnce = useRef(false)
  useFocusEffect(
    useCallback(() => {
      void load(loadedOnce.current)
      loadedOnce.current = true
    }, [load]),
  )

  return { data, setData, loading, error, reload }
}
