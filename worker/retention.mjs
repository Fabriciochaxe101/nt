const orderMediaCategories = new Set([
  'order_photo', 'order_audio', 'order_preview', 'order_thumbnail', 'order_final',
])

function toMediaAsset(row) {
  return {
    publicId: row.cloudinary_public_id,
    resourceType: row.resource_type,
    deliveryType: row.delivery_type,
    accessLevel: row.access_level,
  }
}

async function hasPublishedOrActiveReference(db, asset, now) {
  const [products, templates, scenes, characterReferences, templateLinks, personalizations] = await Promise.all([
    db.from('products').select('id').eq('cover_media_id', asset.id).limit(1),
    db.from('templates').select('id').or(`cover_media_id.eq.${asset.id},demo_media_id.eq.${asset.id}`).limit(1),
    db.from('template_scenes').select('id').or(`video_base_asset_id.eq.${asset.id},fixed_audio_asset_id.eq.${asset.id}`).limit(1),
    db.from('character_reference_assets').select('character_id').eq('media_asset_id', asset.id).limit(1),
    db.from('template_media_assets').select('template_id').eq('media_asset_id', asset.id).limit(1),
    db.from('personalizations').select('order_id').eq('photo_media_id', asset.id),
  ])
  if ([products, templates, scenes, characterReferences, templateLinks, personalizations].some((result) => result.error)) {
    throw new Error('Retention reference check failed.')
  }
  if (products.data.length || templates.data.length || scenes.data.length || characterReferences.data.length || templateLinks.data.length) return true
  const orderIds = personalizations.data.map((row) => row.order_id)
  if (!orderIds.length) return false
  const { data: orders, error } = await db.from('orders').select('id,expires_at,production_status').in('id', orderIds)
  if (error) throw new Error('Retention order check failed.')
  return orders.some((order) => order.production_status !== 'expired'
    && order.production_status !== 'cancelled'
    && (!order.expires_at || new Date(order.expires_at).getTime() > now.getTime()))
}

export async function runRetentionCleanup({ db, media, now = new Date(), batchSize = 100 }) {
  const expiredStatuses = ['draft', 'queued', 'processing', 'preview_ready', 'paid', 'completed', 'failed', 'cancelled']
  const { data: expiredOrders, error: ordersError } = await db.from('orders')
    .select('id')
    .in('production_status', expiredStatuses)
    .lte('expires_at', now.toISOString())
    .limit(batchSize)
  if (ordersError) throw new Error('Expired order scan failed.')

  let purgedOrders = 0
  for (const order of expiredOrders ?? []) {
    const { error: personalizationError } = await db.from('personalizations').delete().eq('order_id', order.id)
    if (personalizationError) throw new Error('Personalization retention cleanup failed.')
    const { error: jobError } = await db.from('generation_jobs').update({
      status: 'cancelled',
      current_stage: 'expired',
      lease_expires_at: null,
      worker_id: null,
      completed_at: now.toISOString(),
    }).eq('order_id', order.id).in('status', ['queued', 'retrying', 'processing'])
    if (jobError) throw new Error('Expired generation cancellation failed.')
    const { error: orderError } = await db.from('orders').update({
      production_status: 'expired',
      visitor_session_hash: null,
      user_id: null,
    }).eq('id', order.id)
    if (orderError) throw new Error('Expired order anonymization failed.')
    purgedOrders += 1
  }

  const { data: expiredAssets, error: assetsError } = await db.from('media_assets')
    .select('*').lte('expires_at', now.toISOString()).order('expires_at').limit(batchSize)
  if (assetsError) throw new Error('Expired media scan failed.')

  let deletedAssets = 0
  for (const asset of expiredAssets ?? []) {
    if (!orderMediaCategories.has(asset.category) && asset.category !== 'test') continue
    if (asset.order_id) {
      const { data: order, error } = await db.from('orders').select('expires_at,production_status').eq('id', asset.order_id).maybeSingle()
      if (error) throw new Error('Media owner check failed.')
      if (order && !['expired', 'cancelled'].includes(order.production_status)) continue
    }
    if (await hasPublishedOrActiveReference(db, asset, now)) continue
    const deleted = await media.deleteAsset(toMediaAsset(asset))
    if (!['ok', 'not found'].includes(deleted?.result)) continue
    const { error } = await db.from('media_assets').delete().eq('id', asset.id)
    if (error) throw new Error('Cloud media metadata cleanup failed.')
    deletedAssets += 1
  }
  return { purgedOrders, deletedAssets }
}
