import { createClient } from '@supabase/supabase-js'

export default async function handler(req, res) {
  if (req.method !== 'POST') {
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
    const {
      telegramId,
      username = null,
      firstName = null,
      amount,
      memo = 'شحن تجريبي',
      expiresIn = '15'
    } = req.body || {}

    const numericTgId = Number(telegramId)
    const numericAmount = Number(amount)

    if (!Number.isFinite(numericTgId) || numericTgId <= 0) {
      return res.status(400).json({ message: 'telegramId غير صالح' })
    }
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      return res.status(400).json({ message: 'المبلغ يجب أن يكون أكبر من صفر' })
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
        .insert({
          telegram_id: numericTgId,
          username,
          first_name: firstName,
          balance_lira: 0
        })
        .select('*')
        .single()

      if (createErr) {
        return res.status(500).json({ message: 'خطأ في إنشاء المحفظة', details: createErr.message })
      }
      wallet = created
    }

    const transactionId = `bl_${wallet.telegram_id}_${Date.now()}`

    let data = {}
    if (isMock) {
      data = {
        mock: true,
        status: 'PENDING',
        qr: `MOCK_QR_${transactionId}`,
        link: `https://example.invalid/mock-pay/${transactionId}`
      }
    } else {
      const response = await fetch(`${baseUrl}/gateway/invoice`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': apiKey
        },
        signal: AbortSignal.timeout(8000),
        body: JSON.stringify({
          transactionId,
          amount: numericAmount,
          memo,
          expiresIn: String(expiresIn)
        })
      })

      const rawText = await response.text()
      try {
        data = rawText ? JSON.parse(rawText) : {}
      } catch {
        data = { raw: rawText }
      }

      if (!response.ok) {
        const statusCode = response.status >= 400 && response.status < 600 ? response.status : 502
        return res.status(statusCode).json({
          message: 'فشل إنشاء الفاتورة من Bitlira',
          upstreamStatus: response.status,
          details: data
        })
      }
    }

    const { error: insertError } = await supabaseAdmin
      .from('bitlira_transactions')
      .insert({
        wallet_id: wallet.id,
        transaction_id: transactionId,
        type: 'deposit',
        amount: numericAmount,
        status: data.status || 'PENDING',
        memo,
        qr: data.qr || null,
        link: data.link || null,
        credited: false,
        raw_response: data
      })

    if (insertError) {
      return res.status(500).json({
        message: 'تعذر حفظ الفاتورة في قاعدة البيانات',
        details: insertError.message
      })
    }

    return res.status(200).json({
      wallet,
      transactionId,
      status: data.status || 'PENDING',
      qr: data.qr,
      link: data.link,
      mock: isMock
    })
  } catch (err) {
    console.error('invoice error:', {
      message: err?.message,
      code: err?.cause?.code,
      name: err?.name
    })
    return res.status(500).json({
      message: err?.message || 'خطأ داخلي',
      code: err?.cause?.code || err?.name || null
    })
  }
}
