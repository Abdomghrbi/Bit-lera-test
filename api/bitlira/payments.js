import { createClient } from '@supabase/supabase-js'

export default async function handler(req, res) {
  if (req.method !== 'POST' && req.method !== 'GET') {
    return res.status(405).json({ message: 'Method not allowed' })
  }

  const supabaseUrl = (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '').trim()
  const serviceRoleKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim()
  const baseUrl = (process.env.BITLIRA_BASE_URL || 'https://knziapi.bitknz.com').trim().replace(/\/+$/, '')
  const apiKey = (process.env.BITLIRA_API_KEY || '').trim()
  const isMock = process.env.BITLIRA_MOCK === 'true'

  if (!supabaseUrl || !serviceRoleKey) {
    return res.status(500).json({
      message: 'متغيرات Supabase مفقودة على الخادم',
      hasUrl: Boolean(supabaseUrl),
      hasServiceKey: Boolean(serviceRoleKey)
    })
  }

  if (!apiKey && !isMock) {
    return res.status(500).json({ message: 'BITLIRA_API_KEY غير مضبوط على الخادم' })
  }

  try {
    const source = req.method === 'GET' ? (req.query || {}) : (req.body || {})
    const rawTgId = source.telegramId ?? source.telegram_id
    const numericTgId = Number(rawTgId)

    if (!Number.isFinite(numericTgId) || numericTgId <= 0) {
      return res.status(400).json({ message: 'telegramId غير صالح' })
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false }
    })

    const { data: wallet, error: walletErr } = await supabaseAdmin
      .from('wallets')
      .select('*')
      .eq('telegram_id', numericTgId)
      .maybeSingle()

    if (walletErr) {
      return res.status(500).json({ message: 'خطأ في قراءة المحفظة', details: walletErr.message })
    }

    if (!wallet) {
      return res.status(404).json({ message: 'المحفظة غير موجودة' })
    }

    const { data: pendingTxs, error: txErr } = await supabaseAdmin
      .from('bitlira_transactions')
      .select('*')
      .eq('wallet_id', wallet.id)
      .eq('type', 'deposit')
      .eq('credited', false)
      .order('created_at', { ascending: false })
      .limit(50)

    if (txErr) {
      return res.status(500).json({ message: 'خطأ في قراءة المعاملات', details: txErr.message })
    }

    let paymentsList = []
    if (isMock) {
      paymentsList = (pendingTxs || []).map((tx) => ({
        transactionId: tx.transaction_id,
        status: 'SUCCESS',
        mock: true
      }))
    } else {
      const response = await fetch(`${baseUrl}/gateway/payments`, {
        method: 'GET',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey
        },
        signal: AbortSignal.timeout(8000)
      })

      const rawText = await response.text()
      let data = {}
      try {
        data = rawText ? JSON.parse(rawText) : {}
      } catch {
        data = { raw: rawText }
      }

      if (!response.ok) {
        const statusCode = response.status >= 400 && response.status < 600 ? response.status : 502
        return res.status(statusCode).json({
          message: 'فشل جلب المدفوعات من Bitlira',
          upstreamStatus: response.status,
          details: data
        })
      }

      paymentsList = Array.isArray(data)
        ? data
        : Array.isArray(data.payments)
          ? data.payments
          : Array.isArray(data.data)
            ? data.data
            : []
    }

    const statusByTxId = new Map()
    for (const item of paymentsList) {
      const txId = item?.transactionId || item?.transaction_id || item?.id
      if (txId) {
        statusByTxId.set(String(txId), String(item?.status || 'PENDING').toUpperCase())
      }
    }

    let synced = 0
    let confirmedCount = 0

    for (const tx of pendingTxs || []) {
      const remoteStatus = statusByTxId.get(String(tx.transaction_id))
      if (!remoteStatus) continue

      synced += 1

      if (remoteStatus === 'SUCCESS' || remoteStatus === 'PAID' || remoteStatus === 'COMPLETED') {
        const { error: rpcErr } = await supabaseAdmin.rpc('confirm_bitlira_deposit', {
          p_transaction_id: tx.transaction_id,
          p_raw_response: { syncedFrom: isMock ? 'mock' : 'gateway', status: remoteStatus }
        })

        if (!rpcErr) {
          confirmedCount += 1
        } else {
          await supabaseAdmin
            .from('bitlira_transactions')
            .update({ status: remoteStatus })
            .eq('id', tx.id)
        }
      } else if (remoteStatus !== tx.status) {
        await supabaseAdmin
          .from('bitlira_transactions')
          .update({ status: remoteStatus })
          .eq('id', tx.id)
      }
    }

    const { data: updatedWallet } = await supabaseAdmin
      .from('wallets')
      .select('*')
      .eq('id', wallet.id)
      .single()

    return res.status(200).json({
      wallet: updatedWallet || wallet,
      synced,
      confirmedCount,
      mock: isMock
    })
  } catch (err) {
    console.error('payments sync error:', {
      message: err?.message,
      code: err?.cause?.code,
      name: err?.name
    })
    return res.status(500).json({
      message: err?.message || 'خطأ داخلي في المزامنة',
      code: err?.cause?.code || err?.name || null
    })
  }
}
