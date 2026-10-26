import { APIGatewayProxyEvent, APIGatewayProxyResult, Context } from "aws-lambda";
import { Product, ProductRepository } from "/opt/nodejs/productsLayer";
import { DynamoDB, Lambda } from "aws-sdk"
import * as AWSXRay from "aws-xray-sdk-core"
import { ProductEvent, ProductEventType } from "/opt/nodejs/productsEventsLayer";

AWSXRay.captureAWS(require("aws-sdk"))

const productsDdb = process.env.PRODUCTS_DDB!
const ddbClient = new DynamoDB.DocumentClient()

const lambdaClient = new Lambda()
const productEventFunctionName = process.env.PRODUCT_EVENTS_FUNCTION_NAME!

const productRepository = new ProductRepository(ddbClient, productsDdb)

export async function handler(event: APIGatewayProxyEvent, context: Context): Promise<APIGatewayProxyResult> {
    
    const lambdaRequestId = context.awsRequestId
    const apiRequestId = event.requestContext.requestId

    console.log(`API Request ID: ${apiRequestId} - Lambda Request ID: ${lambdaRequestId}`)

    const method = event.httpMethod
    if (event.resource === "/products"){

        const productRequest = JSON.parse(event.body!) as Product
        const productCreated = await productRepository.create(productRequest)
        
        const response = await sendProductEvent(productCreated, ProductEventType.CREATED, "pedro@email.com.br", lambdaRequestId)
        console.log(`Product event sent: ${response}`)

        return {
            statusCode: 201,
            body: JSON.stringify(productCreated)
        }
    }
    else if (event.resource === "/products/{id}"){
        const productId = event.pathParameters!.id as string
        var logText = `/products/${productId}`

        if (method == "PUT") {
            console.log(`PUT ${logText}`)

            try{
                const productRequest = JSON.parse(event.body!) as Product
                const productUpdated = await productRepository.updateProduct(productId, productRequest)

                const response = await sendProductEvent(productUpdated, ProductEventType.UPDATED, "pedro@email.com.br", lambdaRequestId)
                console.log(`Product event sent: ${response}`)

                return {
                    statusCode: 200,
                    body: JSON.stringify(productUpdated)
                }
            }
            catch (ConditionalCheckFailedExpression){
                return{
                    statusCode: 404,
                    body: 'Product not found'
                }
            }
        }
        else if (method == "DELETE") {
            console.log(`DELETE ${logText}`)

            try{
                const productDeleted = await productRepository.deleteProduct(productId)

                const response = await sendProductEvent(productDeleted, ProductEventType.DELETED, "pedro@email.com.br", lambdaRequestId)
                console.log(`Product event sent: ${response}`)

                return {
                    statusCode: 200,
                    body: JSON.stringify(productDeleted)
                }
            }
            catch (error){
                return{
                    statusCode: 404,
                    body: (<Error> error).message
                }
            }
        }
    }

    return {
        statusCode: 400,
        body: "Bad Request"
    }
}

function sendProductEvent(product: Product, eventType: ProductEventType, email: string, lambdaRequestId: string) {
    const event: ProductEvent = {
        email: email,
        eventType: eventType,
        productId: product.id,
        productCode: product.code,
        productPrice: product.price,
        requestId: lambdaRequestId
    }

    return lambdaClient.invoke({
        FunctionName: productEventFunctionName,
        InvocationType: "RequestResponse",
        Payload: JSON.stringify(event)
    }).promise()
}