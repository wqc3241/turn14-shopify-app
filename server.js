// server.js - Turn14 Shopify Shipping Carrier Service
require('dotenv').config();
const express = require('express');
const axios = require('axios');
const crypto = require('crypto');

const app = express();
app.use(express.json());

// Configuration
const SHOPIFY_API_KEY = process.env.SHOPIFY_API_KEY;
const SHOPIFY_API_SECRET = process.env.SHOPIFY_API_SECRET;
const TURN14_CLIENT_ID = process.env.TURN14_CLIENT_ID;
const TURN14_CLIENT_SECRET = process.env.TURN14_CLIENT_SECRET;
const TURN14_API_URL = process.env.TURN14_API_URL || 'https://apitest.turn14.com/v1';

// Turn14 Authentication
let turn14Token = null;
let tokenExpiry = null;

async function getTurn14Token() {
  if (turn14Token && tokenExpiry && Date.now() < tokenExpiry) {
    return turn14Token;
  }

  try {
    // Turn14 uses form-urlencoded for token requests
    const params = new URLSearchParams();
    params.append('client_id', TURN14_CLIENT_ID);
    params.append('client_secret', TURN14_CLIENT_SECRET);
    params.append('grant_type', 'client_credentials');

    const response = await axios.post(`${TURN14_API_URL}/token`, params, {
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded'
      }
    });

    turn14Token = response.data.access_token;
    tokenExpiry = Date.now() + (response.data.expires_in * 1000) - 60000; // Refresh 1 min before expiry
    
    console.log('Turn14 authentication successful');
    return turn14Token;
  } catch (error) {
    console.error('Turn14 authentication error:', error.response?.data || error.message);
    throw new Error('Failed to authenticate with Turn14');
  }
}

// Verify Shopify webhook signature
function verifyShopifyWebhook(data, hmac) {
  const hash = crypto
    .createHmac('sha256', SHOPIFY_API_SECRET)
    .update(data, 'utf8')
    .digest('base64');
  return hash === hmac;
}

// Main carrier service endpoint - called by Shopify during checkout
app.post('/shipping-rates', async (req, res) => {
  try {
    const { rate } = req.body;
    
    console.log('Shipping rate request received:', JSON.stringify(rate, null, 2));

    // Extract cart items
    const items = rate.items.map(item => ({
      sku: item.sku,
      quantity: item.quantity,
      grams: item.grams,
      price: item.price
    }));

    // Get shipping address
    const destination = rate.destination;
    const origin = rate.origin;

    // Call Turn14 API for shipping quotes
    const shippingRates = await getTurn14ShippingRates(items, destination, origin);

    // Format response for Shopify
    const response = {
      rates: shippingRates.map(rate => ({
        service_name: rate.service_name,
        description: rate.description,
        service_code: rate.service_code,
        currency: rate.currency,
        total_price: rate.total_price,
        phone_required: false,
        min_delivery_date: rate.min_delivery_date,
        max_delivery_date: rate.max_delivery_date
      }))
    };

    console.log('Returning rates:', JSON.stringify(response, null, 2));
    res.json(response);

  } catch (error) {
    console.error('Error processing shipping rates:', error.message);
    res.status(500).json({
      rates: []
    });
  }
});

// Get shipping rates from Turn14
async function getTurn14ShippingRates(items, destination, origin) {
  try {
    const token = await getTurn14Token();

    // Step 1: Get available shipping methods
    console.log('Fetching Turn14 shipping methods...');
    const methodsResponse = await axios.get(`${TURN14_API_URL}/shipping`, {
      headers: {
        'Authorization': `Bearer ${token}`
      }
    });

    const shippingMethods = methodsResponse.data.data || [];
    console.log(`Found ${shippingMethods.length} shipping methods`);

    // Step 2: Get item shipping estimations for all items
    console.log('Fetching shipping estimations for items:', items.map(i => i.sku).join(', '));
    
    const itemIds = items.map(item => item.sku).join(',');
    const estimationResponse = await axios.get(
      `${TURN14_API_URL}/shipping/item_estimation`,
      {
        headers: {
          'Authorization': `Bearer ${token}`
        },
        params: {
          item_id: itemIds
        }
      }
    );

    const estimations = estimationResponse.data.data || [];
    console.log(`Received ${estimations.length} shipping estimations`);

    // Step 3: Calculate shipping rates based on estimations
    const rates = [];

    // Check if items can be shipped
    const canShipAll = estimations.every(est => 
      est.attributes?.ground_continental_us_base_rate?.can_ship !== false
    );

    if (!canShipAll) {
      console.warn('Some items cannot be shipped to this location');
      return [{
        service_name: 'Shipping Unavailable',
        description: 'Some items cannot be shipped to your location',
        service_code: 'TURN14_UNAVAILABLE',
        currency: 'USD',
        total_price: '999999', // High price to discourage selection
        min_delivery_date: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
        max_delivery_date: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
      }];
    }

    // Calculate total shipping costs
    let totalMin = 0;
    let totalAvg = 0;
    let totalMax = 0;
    let totalFees = 0;

    estimations.forEach((estimation, index) => {
      const baseRate = estimation.attributes?.ground_continental_us_base_rate;
      const fees = estimation.attributes?.fees || [];
      const quantity = items[index]?.quantity || 1;

      if (baseRate && baseRate.can_ship) {
        totalMin += (baseRate.min || 0) * quantity;
        totalAvg += (baseRate.average || 0) * quantity;
        totalMax += (baseRate.max || 0) * quantity;

        // Add fees (only numeric fees)
        fees.forEach(fee => {
          const feeAmount = parseFloat(fee.fee);
          if (!isNaN(feeAmount)) {
            totalFees += feeAmount * quantity;
          }
        });
      }
    });

    // Add fees to totals
    totalMin += totalFees;
    totalAvg += totalFees;
    totalMax += totalFees;

    // Create rate options based on shipping methods and cost estimation
    // Use average cost for Ground shipping
    if (shippingMethods.length > 0) {
      shippingMethods.forEach(method => {
        const attrs = method.attributes;
        const isGround = attrs.transportation_name.toLowerCase().includes('ground');
        
        // Apply multiplier for expedited shipping
        let costMultiplier = 1;
        let deliveryDays = 5;
        
        if (attrs.transportation_name.toLowerCase().includes('next day')) {
          costMultiplier = 2.5;
          deliveryDays = 1;
        } else if (attrs.transportation_name.toLowerCase().includes('2nd day') || 
                   attrs.transportation_name.toLowerCase().includes('second day')) {
          costMultiplier = 2;
          deliveryDays = 2;
        } else if (attrs.transportation_name.toLowerCase().includes('3 day')) {
          costMultiplier = 1.5;
          deliveryDays = 3;
        }

        const estimatedCost = totalAvg * costMultiplier;
        
        const minDate = new Date();
        minDate.setDate(minDate.getDate() + deliveryDays);
        const maxDate = new Date();
        maxDate.setDate(maxDate.getDate() + deliveryDays + 2);

        rates.push({
          service_name: attrs.transportation_name,
          description: `${attrs.carrier_name} - Estimated ${deliveryDays} business day${deliveryDays > 1 ? 's' : ''}`,
          service_code: `TURN14_${method.id}`,
          currency: 'USD',
          total_price: Math.round(estimatedCost * 100).toString(), // Convert to cents
          min_delivery_date: minDate.toISOString().split('T')[0],
          max_delivery_date: maxDate.toISOString().split('T')[0]
        });
      });
    } else {
      // Fallback: Create a default ground shipping option
      rates.push({
        service_name: 'Ground Shipping',
        description: 'Standard Ground Delivery',
        service_code: 'TURN14_GROUND',
        currency: 'USD',
        total_price: Math.round(totalAvg * 100).toString(),
        min_delivery_date: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
        max_delivery_date: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
      });
    }

    console.log('Calculated rates:', JSON.stringify(rates, null, 2));
    return rates;

  } catch (error) {
    console.error('Turn14 API error:', error.response?.data || error.message);
    console.error('Error details:', {
      status: error.response?.status,
      statusText: error.response?.statusText,
      data: error.response?.data
    });
    
    // Return fallback rate if Turn14 fails
    return [{
      service_name: 'Standard Shipping',
      description: 'Estimated shipping (rates unavailable)',
      service_code: 'TURN14_FALLBACK',
      currency: 'USD',
      total_price: '1500', // $15.00 as fallback
      min_delivery_date: new Date(Date.now() + 5 * 24 * 60 * 60 * 1000).toISOString().split('T')[0],
      max_delivery_date: new Date(Date.now() + 10 * 24 * 60 * 60 * 1000).toISOString().split('T')[0]
    }];
  }
}

// Health check endpoint
app.get('/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Shopify OAuth callback (for app installation)
app.get('/auth/callback', async (req, res) => {
  const { shop, code } = req.query;
  
  if (!shop || !code) {
    return res.status(400).send('Missing shop or code parameter');
  }

  try {
    // Exchange code for access token
    const response = await axios.post(`https://${shop}/admin/oauth/access_token`, {
      client_id: SHOPIFY_API_KEY,
      client_secret: SHOPIFY_API_SECRET,
      code
    });

    const accessToken = response.data.access_token;
    
    // Store access token (in production, save to database)
    console.log(`Access token received for shop: ${shop}`);
    
    // Create carrier service
    await createCarrierService(shop, accessToken);
    
    res.send('App installed successfully! You can close this window.');
  } catch (error) {
    console.error('OAuth error:', error.response?.data || error.message);
    res.status(500).send('Installation failed');
  }
});

// Create carrier service in Shopify
async function createCarrierService(shop, accessToken) {
  try {
    const carrierServiceUrl = `https://your-app-domain.com/shipping-rates`; // Replace with your actual domain
    
    const response = await axios.post(
      `https://${shop}/admin/api/2024-01/carrier_services.json`,
      {
        carrier_service: {
          name: 'Turn14 Real-Time Rates',
          callback_url: carrierServiceUrl,
          service_discovery: true
        }
      },
      {
        headers: {
          'X-Shopify-Access-Token': accessToken,
          'Content-Type': 'application/json'
        }
      }
    );

    console.log('Carrier service created:', response.data);
  } catch (error) {
    console.error('Error creating carrier service:', error.response?.data || error.message);
    throw error;
  }
}

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Turn14 Shipping App running on port ${PORT}`);
});

// Export for testing
module.exports = app;