import { createClient } from '@supabase/supabase-js'

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method not allowed' })
  }

  const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY
  const baseUrl = process.env.BITLIRA_BASE_URL || 'https://knziapi.bitknz.com'
  const apiKey = process.env.BITLIRA_API_KEY

  if (!supabaseUrl || !serviceRoleKey) {
    return res.status(500).json({ message: 'متغيرات Supabase مفقودة على الخادم' })
  }
  if (!apiKey) {
    return res.status(500).json({ message: 'BITLIRA_API_KEY غير مضبوط على الخادم' })
  }

  try {
    const {
      telegramId,
      rrn,
      transactionId,
      qr,
      status = 'SUCCESS',
      mobileNumber,
      metaData = [],
      amount = 0
    } = req.body || {}

    const numericTgId = Number(telegramId)
    if (!Number.isFinite(numericTgId) || numericTgId <= 0) {
      return res.status(400).json({ message: 'telegramId غير صالح' })
    }
    if (!rrn || !mobileNumber) {
      return res.status(400).json({ message: 'rrn و mobileNumber مطلوبان' })
    }

    const supabaseAdmin = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false }
    })

    let { data: wallet, error: walletErr } = await supabaseAdmin
      .from('wallets')
      .select('*')
      .eq('telegram_id', numericTgId)
      .maybeSingle()

    if (walletErr) {
      return res.status(500).json({ message: 'خطأ في قراءة المحفظة', details: walletErr.message })
    }

    if (!wallet) {
      const { data: created, error: createErr } = await supabaseAdmin
        .from('wallets')
        .insert({ telegram_id: numericTgId, balance_lira: 0 })
        .select('*')
        .single()

      if (createErr) {
        return res.status(500).json({ message: 'خطأ في إنشاء المحفظة', details: createErr.message })
      }
      wallet = created
    }

    const txRef = transactionId || qr
    const safeMeta = Array.isArray(metaData) ? metaData : []

    const response = await fetch(`${baseUrl}/gateway/pay`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey
      },
      body: JSON.stringify({
        rrn: String(rrn).trim(),
        transactionId: txRef,
        status,
        mobileNumber: String(mobileNumber).trim(),
        metaData: safeMeta
      })
    })

    const rawText = await response.text()
    let data = {}
    try {
      data = rawText ? JSON.parse(rawText) : {}
    } catch {
      data = { raw: rawText }
    }

    if (!response.ok) {
      return res.status(response.status).json({
        message: 'فشل تنفيذ الدفع من Bitlira',
        details: data
      })
    }

    const localTxId = transactionId || `pay_${Date.now()}`
    const { error: upsertErr } = await supabaseAdmin
      .from('bitlira_transactions')
      .upsert(
        {
          wallet_id: wallet.id,
          transaction_id: localTxId,
          rrn: String(rrn).trim(),
          type: 'pay',
          amount: Number(amount) || 0,
          status: data.status || 'QUEUED',
          qr: qr || null,
          raw_response: data
        },
        { onConflict: 'transaction_id' }
      )

    if (upsertErr) {
      return res.status(500).json({ message: 'تعذر حفظ الدفع', details: upsertErr.message })
    }

    return res.status(200).json({
      transactionId: localTxId,
      status: data.status || 'QUEUED',
      raw: data
    })
  } catch (err) {
    return res.status(500).json({ message: err.message || 'خطأ داخلي' })
  }
}
