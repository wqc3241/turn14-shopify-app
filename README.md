# Turn14 Shopify Real-Time Shipping App

This Shopify app integrates with Turn14's API to provide real-time shipping estimates during checkout and in the shipping calculator.

## Features

- Real-time shipping rates from Turn14 API
- Automatic cart item sync
- Multiple shipping options
- Delivery date estimates
- Fallback rates if API fails

## Prerequisites

- Node.js 16+ installed
- Shopify Partner account
- Turn14 API credentials
- Public HTTPS URL for your app (required by Shopify)

## Setup Instructions

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Copy `.env.example` to `.env`:

```bash
cp .env.example .env
```

**For Testing with Turn14 Test Environment**, the `.env` file is already pre-configured with test credentials:

```bash
# Turn14 API Credentials (Test Environment)
TURN14_CLIENT_ID=3e7cd86b1c1af44f6a1f10af6672407373d507d3
TURN14_CLIENT_SECRET=21bd5028e305405df8319e56e265df2ab0cc4d68
TURN14_API_URL=https://apitest.turn14.com/v1
```

You still need to add your Shopify credentials:
- **SHOPIFY_API_KEY**: From your Shopify Partner dashboard
- **SHOPIFY_API_SECRET**: From your Shopify Partner dashboard
- **APP_URL**: Your public app URL (e.g., https://your-domain.com)

**For Production**, update these values with your production Turn14 credentials:
```bash
TURN14_API_URL=https://api.turn14.com/v1
TURN14_CLIENT_ID=your_production_client_id
TURN14_CLIENT_SECRET=your_production_client_secret
```

### 2.5 Test Turn14 Authentication

Before proceeding, verify your Turn14 credentials work:

```bash
node test-turn14-auth.js
```

You should see:
```
✓ Authentication successful!
✓ Turn14 API is configured correctly!
```

If authentication fails, check your credentials and network connection.

### 3. Create Shopify App

1. Go to [Shopify Partners](https://partners.shopify.com/)
2. Create a new app
3. Set the App URL to your public domain
4. Add OAuth redirect URL: `https://your-domain.com/auth/callback`
5. Set required API scopes:
   - `write_shipping`
   - `read_products`
   - `read_orders`

### 4. Deploy Your App

Deploy to a hosting platform with HTTPS support:

**Option A: Heroku**
```bash
heroku create your-app-name
git push heroku main
```

**Option B: Railway**
```bash
railway login
railway init
railway up
```

**Option C: DigitalOcean, AWS, Google Cloud**
- Deploy as a Node.js application
- Ensure HTTPS is configured
- Set environment variables in your hosting platform

### 5. Update Carrier Service URL

In `server.js`, update line 126 with your actual domain:
```javascript
const carrierServiceUrl = `https://your-actual-domain.com/shipping-rates`;
```

### 6. Install App on Your Shopify Store

1. Go to: `https://your-shopify-store.myshopify.com/admin/oauth/authorize?client_id=YOUR_API_KEY&scope=write_shipping,read_products,read_orders&redirect_uri=https://your-domain.com/auth/callback`
2. Replace `your-shopify-store`, `YOUR_API_KEY`, and `your-domain.com` with actual values
3. Click "Install app"

### 7. Configure Shipping in Shopify

1. In your Shopify admin, go to **Settings > Shipping and delivery**
2. Click on your shipping profile
3. You should see "Turn14 Real-Time Rates" as an available carrier
4. Enable it for your shipping zones

## Testing

### Test the App Locally (Development)

1. Use ngrok to create a public URL:
```bash
ngrok http 3000
```

2. Update your Shopify app settings with the ngrok URL

3. Run the app:
```bash
npm run dev
```

### Test Shipping Rates

1. Add products to cart on your Shopify store
2. Go to checkout
3. Enter a shipping address
4. You should see Turn14 shipping rates appear

## Turn14 API Integration

### Authentication
The app uses OAuth 2.0 with client credentials grant type. Authentication flow:

1. Request token from `https://apitest.turn14.com/v1/token` (test) or `https://api.turn14.com/v1/token` (production)
2. Use `application/x-www-form-urlencoded` format
3. Receive Bearer token (automatically cached and refreshed)

**Test Credentials Provided:**
- Client ID: `3e7cd86b1c1af44f6a1f10af6672407373d507d3`
- Client Secret: `21bd5028e305405df8319e56e265df2ab0cc4d68`
- Test API: `https://apitest.turn14.com/v1`

### Shipping Estimation Flow

The app uses Turn14's two-step shipping process:

**Step 1: Get Available Shipping Methods**
```
GET /v1/shipping
```
Returns available carriers and service levels (UPS Next Day Air, UPS Ground, etc.)

**Step 2: Get Item Shipping Estimations**
```
GET /v1/shipping/item_estimation?item_id=12345678,23456789
```
Returns min/average/max costs and fees for each item

**Step 3: Calculate Total Rates**
The app combines shipping methods with item estimations to provide accurate rates:
- Ground shipping uses average cost
- Expedited services apply multipliers (Next Day = 2.5x, 2nd Day = 2x, 3 Day = 1.5x)
- Adds residential and handling fees automatically
- Checks if items can be shipped to the destination

### Testing Shipping Estimation

Test the shipping API separately:

```bash
node test-shipping-estimation.js
```

**Important**: Update `TEST_ITEM_IDS` in the test script with actual Turn14 item IDs from your catalog. You can get item IDs by calling the Turn14 items endpoint.

## Troubleshooting

### Rates Not Showing
- Check server logs for errors
- Verify Turn14 API credentials are correct
- Ensure products have SKUs that match Turn14 inventory
- Check that carrier service is enabled in Shopify settings

### Authentication Errors
- Verify environment variables are set correctly
- Check Turn14 token hasn't expired
- Ensure Shopify app has correct scopes

### Carrier Service Not Appearing
- Verify app is installed correctly
- Check carrier service was created (check logs)
- Ensure shipping zones are configured in Shopify

## API Endpoints

- `POST /shipping-rates` - Called by Shopify for rate calculations
- `GET /auth/callback` - OAuth callback for app installation
- `GET /health` - Health check endpoint

## Production Checklist

- [ ] HTTPS configured and working
- [ ] Environment variables set on hosting platform
- [ ] Turn14 API credentials tested
- [ ] Shopify app installed and carrier service created
- [ ] Error logging and monitoring configured
- [ ] Database for storing access tokens (recommended)
- [ ] Rate limiting implemented
- [ ] Webhook signature verification in place

## Support

For Turn14 API documentation and support, contact Turn14 directly or refer to their API documentation.

For Shopify carrier service documentation, visit: https://shopify.dev/docs/apps/selling-strategies/shipping/custom-shipping-rates

## License

ISC