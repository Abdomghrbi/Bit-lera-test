import { getBitliraConfig, supabaseAdmin } from './_supabase.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method not allowed' })
  }

  try {
    const { startDate, endDate } = req.body || {}
    const { baseUrl, apiKey } = getBitliraConfig()
    if (!apiKey) {
      return res.status(500).json({ message: 'BITLIRA_API_KEY غير مضبوط على الخادم' })
    }

    const body = {}
    if (startDate) body.startDate = startDate
    if (endDate) body.endDate = endDate

    const response = await fetch(`${baseUrl}/gateway/payments`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey
      },
      body: JSON.stringify(body)
    })

    const list = await response.json().catch(() => [])
    if (!response.ok || !Array.isArray(list)) {
      return res.status(response.status || 500).json({
        message: 'تعذر سحب المعاملات من Bitlira',
        details: list
      })
    }

    let confirmedCount = 0

    for (const item of list) {
      if (!item?.transactionId) continue

      if (item.status === 'SUCCESS') {
        const { data: rpcRows } = await supabaseAdmin.rpc('confirm_bitlira_deposit', {
          p_transaction_id: item.transactionId,
          p_amount: item.amount ?? null,
          p_raw: item
        })

        const result = Array.isArray(rpcRows) ? rpcRows[0] : rpcRows
        if (result?.confirmed) confirmedCount += 1
      } else if (item.status === 'FAIL' || item.status === 'FAILED') {
        await supabaseAdmin
          .from('bitlira_transactions')
          .update({ status: item.status, raw_response: item })
          .eq('transaction_id', item.transactionId)
          .eq('credited', false)
      }
    }

    return res.status(200).json({
      synced: list.length,
      confirmedCount
    })
  } catch (err) {
    return res.status(500).json({ message: err.message || 'خطأ في المزامنة' })
  }
}
